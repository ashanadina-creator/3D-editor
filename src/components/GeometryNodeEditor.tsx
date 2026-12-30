import React, { useMemo, useState } from 'react';
import { Check, Database, Eye, EyeOff, GitBranch, Puzzle, RefreshCw, Shuffle, Trash2 } from 'lucide-react';
import {
  GeometryLink,
  GeometryNode,
  GeometryNodeGraphData,
  GeometryNodeType,
  GeometrySocketKind,
  SceneObject,
} from '../engine/types';
import {
  createAnimeHairGeometryNodeGraph,
  createBlankGeometryNodeGraph,
  createChildGraphForParentedNode,
  createDefaultGeometryNode,
  createTreeGeometryNodeGraph,
  evaluateGeometryNodeGraph,
  GEOMETRY_NODE_ADDON_OWNER,
  GEOMETRY_NODE_COLORS,
  GEOMETRY_NODE_GROUPS,
  GEOMETRY_NODE_INPUTS,
  GEOMETRY_NODE_OUTPUTS,
  GEOMETRY_SOCKET_DOT_CLASS,
  resolveGraphAddonId,
  resolveObjectAddonId,
  syncParentPatchToChildNodes,
} from '../engine/geometryNodes';
import { getGeometryNodesModifierConfig } from '../engine/meshModifiers';
import { useDataBlockActions, useDataBlocks, useImageDataBlocks } from '../engine/dataBlocks';
import {
  getAddonLabel,
  isAddonEnabled,
  normalizeAddonId,
  TREE_ADDON_ID,
} from '../addons/registry';
import { EditorAddonsState } from '../addons/types';
import {
  DEFAULT_TREE_PARAMS,
  TREE_PRESETS,
  TreeSpeciesId,
} from '../addons/tree/treeEngine';
import { AnimatableSlider } from './AnimatableValue';
import { applyLinkedNodePatch, NodeStackEditor } from './NodeStackEditor';
import { PivotImagePicker } from './PivotImagePicker';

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
  onToggleModifier?: (enabled: boolean) => void;
  onApplyModifier?: () => void;
  onClose: () => void;
  onNotify?: (message: string) => void;
  addonsState: EditorAddonsState;
}

const KIND_COMPAT: Record<GeometrySocketKind, GeometrySocketKind[]> = {
  geometry: ['geometry'],
  curve: ['curve'],
  points: ['points'],
  number: ['number'],
  vector: ['vector'],
};

function readNodeField(
  node: GeometryNode,
  key: keyof GeometryNode,
  fallback = 0
): number {
  const val = node[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export const GeometryNodeEditor: React.FC<Props> = ({
  object,
  objects,
  onSelectObject,
  onCommitGraph,
  onToggleModifier,
  onApplyModifier,
  onClose,
  onNotify,
  addonsState,
}) => {
  const dataBlockActions = useDataBlockActions();
  const allBlocks = useDataBlocks();
  const [imageBlocks] = useImageDataBlocks();
  const savedGeoBlocks = useMemo(
    () => allBlocks.filter((b) => b.type === 'geometryNodes'),
    [allBlocks]
  );
  const treeEnabled = isAddonEnabled(addonsState, TREE_ADDON_ID);
  const visibleCategories = useMemo(
    () =>
      GEOMETRY_NODE_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => isAddonEnabled(addonsState, item.addonId)),
      })).filter((group) => group.items.length > 0),
    [addonsState]
  );

  const [blocksOpen, setBlocksOpen] = useState(false);
  const [applyToShared, setApplyToShared] = useState(true);
  const [blockNameInput, setBlockNameInput] = useState('');

  const nodes = useMemo(() => object?.geometryNodes ?? [], [object?.geometryNodes]);
  const links = useMemo(() => object?.geometryLinks ?? [], [object?.geometryLinks]);
  const blockId = object?.geometryNodeBlockId;

  const sharedObjects = useMemo(
    () =>
      blockId
        ? objects.filter((o) => o.geometryNodeBlockId === blockId)
        : object
        ? [object]
        : [],
    [blockId, object, objects]
  );

  const defaultLeafImageUrl = useMemo(() => {
    const findImg = (obj?: SceneObject) =>
      obj?.materialNodes?.find((n) => n.type === 'imageTexture' && n.imageDataUrl)?.imageDataUrl ||
      obj?.textureDataUrl;
    const direct = findImg(object);
    if (direct) return direct;
    for (const sibling of sharedObjects) {
      const siblingImg = findImg(sibling);
      if (siblingImg) return siblingImg;
    }
    return undefined;
  }, [object, sharedObjects]);

  const modifierEnabled = useMemo(
    () => getGeometryNodesModifierConfig(object).enabled,
    [object]
  );

  const stats = useMemo(() => {
    if (!nodes.length) return null;
    try {
      return evaluateGeometryNodeGraph(nodes, links, object?.mesh, {
        faceGroups: object?.faceGroups,
      }).stats;
    } catch {
      return null;
    }
  }, [nodes, links, object?.mesh, object?.faceGroups]);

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
          sourceAddonId: (existing.data as unknown as GeometryNodeGraphData | undefined)
            ?.sourceAddonId,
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

  const setNode = (node: GeometryNode, patch: Partial<GeometryNode>) => {
    commit(applyLinkedNodePatch(nodes, node, patch), links);
  };

  const applyTreePreset = (species: TreeSpeciesId) => {
    const preset = TREE_PRESETS.find((p) => p.id === species) ?? TREE_PRESETS[0];
    const graph = createTreeGeometryNodeGraph({
      ...DEFAULT_TREE_PARAMS,
      ...preset.defaults,
      species: preset.id,
      seed: Math.floor(Math.random() * 9000) + 100,
    });
    commit(graph.nodes, graph.links, {
      toastMessage: `Geometry Nodes "${preset.label}" dimuat`,
    });
  };

  const applyAnimeHairPreset = () => {
    const defaultGroup = object?.faceGroups?.find((g) => g.faceIds.length > 0);
    const graph = createAnimeHairGeometryNodeGraph({
      seed: Math.floor(Math.random() * 9000) + 100,
      faceGroupId: defaultGroup?.id ?? '',
      faceGroupName: defaultGroup?.name ?? '',
      strandCount: 9,
      strandLength: 0.95,
    });
    commit(graph.nodes, graph.links, {
      toastMessage: 'Preset "Prosedural Anime Hair" dimuat',
    });
  };

  const applyBlankGraph = () => {
    const graph = createBlankGeometryNodeGraph();
    commit(graph.nodes, graph.links, {
      toastMessage: 'Geometry Node graph kosong dibuat',
    });
  };

  const handleSaveAsDataBlock = async () => {
    if (!object || !nodes.length) return;
    const id = blockId || `geonodes-${Date.now()}`;
    const name =
      blockNameInput.trim() ||
      `${object.name.replace(/ · (Batang|Daun)$/, '')} Graph`;
    const data: GeometryNodeGraphData = {
      nodes,
      links,
      sourceAddonId: resolveGraphAddonId(nodes),
      label: name,
    };
    await dataBlockActions.upsert({
      id,
      name,
      type: 'geometryNodes',
      data,
    });
    commit(nodes, links, {
      blockId: id,
      toastMessage: `Geometry Nodes "${name}" disimpan ke Data-Blocks`,
    });
    setBlockNameInput('');
    onNotify?.(`"${name}" tersimpan di Data-Blocks`);
  };

  const handleLoadDataBlock = (bId: string, name: string, raw: unknown) => {
    const data = raw as Partial<GeometryNodeGraphData> | undefined;
    if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.links)) return;
    commit(data.nodes, data.links, {
      blockId: bId,
      toastMessage: `Data-Block "${name}" diterapkan`,
    });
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

  const renderNodeControls = (
    node: GeometryNode,
    setNode: (target: GeometryNode, patch: Partial<GeometryNode>) => void
  ) => {
    const anim = `geonode:${object?.id ?? 'obj'}:${node.id}`;
    switch (node.type) {
      case 'groupInput':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.seed`}
              label="Seed"
              value={readNodeField(node, 'seed', 1042)}
              min={1}
              max={9999}
              step={1}
              onChangeLive={(v) => setNode(node, { seed: Math.round(v) })}
              formatValue={(v) => `#${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.height`}
              label="Height"
              value={readNodeField(node, 'height', 3.8)}
              min={1.4}
              max={8.0}
              step={0.1}
              onChangeLive={(v) => setNode(node, { height: v })}
              formatValue={(v) => `${v.toFixed(1)}m`}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.radius`}
              label="Trunk R"
              value={readNodeField(node, 'radius', 0.24)}
              min={0.06}
              max={0.55}
              step={0.01}
              onChangeLive={(v) => setNode(node, { radius: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.rootFlare`}
              label="Root Flare"
              value={readNodeField(node, 'rootFlare', 0.65)}
              min={0}
              max={1.3}
              step={0.05}
              onChangeLive={(v) => setNode(node, { rootFlare: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.bend`}
              label="Bend"
              value={readNodeField(node, 'bend', 0.28)}
              min={0}
              max={1.2}
              step={0.02}
              onChangeLive={(v) => setNode(node, { bend: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.twist`}
              label="Twist"
              value={readNodeField(node, 'twist', 0.35)}
              min={0}
              max={1.4}
              step={0.02}
              onChangeLive={(v) => setNode(node, { twist: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.count`}
              label="Branches"
              value={readNodeField(node, 'count', 5)}
              min={2}
              max={8}
              step={1}
              onChangeLive={(v) => setNode(node, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.size`}
              label="Leaf Size"
              value={readNodeField(node, 'size', 0.68)}
              min={0.25}
              max={1.4}
              step={0.02}
              onChangeLive={(v) => setNode(node, { size: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.density`}
              label="Leaf Dens"
              value={readNodeField(node, 'density', 1.0)}
              min={0.4}
              max={2.2}
              step={0.05}
              onChangeLive={(v) => setNode(node, { density: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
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
            onChangeLive={(v) => setNode(node, { value: v })}
            labelWidthClass="w-14"
            valueWidthClass="w-11"
          />
        );

      case 'geoMath':
        return (
          <div className="space-y-1.5">
            <select
              value={node.operation ?? 'multiply'}
              onChange={(e) =>
                setNode(node, {
                  operation: e.target.value as GeometryNode['operation'],
                })
              }
              className="w-full min-h-[30px] rounded-md bg-[#111720] border border-white/10 px-2 text-[10px] text-slate-100"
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
              onChangeLive={(v) => setNode(node, { value: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.valueB`}
              label="Value B"
              value={readNodeField(node, 'valueB', 1)}
              min={0.05}
              max={4}
              step={0.02}
              onChangeLive={(v) => setNode(node, { valueB: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-11"
            />
          </div>
        );

      case 'curveLine':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.segments`}
              label="Segments"
              value={readNodeField(node, 'segments', 7)}
              min={3}
              max={14}
              step={1}
              onChangeLive={(v) => setNode(node, { segments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.tipRatio`}
              label="Tip Ratio"
              value={readNodeField(node, 'tipRatio', 0.34)}
              min={0.05}
              max={1}
              step={0.02}
              onChangeLive={(v) => setNode(node, { tipRatio: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.height`}
              label="Height"
              value={readNodeField(node, 'height', 2.75)}
              min={0.5}
              max={8}
              step={0.1}
              onChangeLive={(v) => setNode(node, { height: v })}
              formatValue={(v) => `${v.toFixed(1)}m`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'curveBend':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.bend`}
              label="Bend"
              value={readNodeField(node, 'bend', 0.28)}
              min={0}
              max={1.2}
              step={0.02}
              onChangeLive={(v) => setNode(node, { bend: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.twist`}
              label="Twist"
              value={readNodeField(node, 'twist', 0.35)}
              min={0}
              max={1.4}
              step={0.02}
              onChangeLive={(v) => setNode(node, { twist: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'selectFaceGroup': {
        const fgs = object?.faceGroups ?? [];
        return (
          <div className="space-y-1.5">
            <select
              value={node.faceGroupId ?? ''}
              onChange={(e) => {
                const picked = fgs.find((g) => g.id === e.target.value);
                setNode(node, {
                  faceGroupId: picked?.id ?? '',
                  faceGroupName: picked?.name ?? '',
                });
              }}
              className="w-full min-h-[30px] rounded-md bg-[#111720] border border-white/10 px-2 text-[10px] text-slate-100"
            >
              <option value="">Semua Face (Auto)</option>
              {fgs.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.faceIds.length} face)
                </option>
              ))}
            </select>
            {fgs.length === 0 && (
              <div className="text-[9px] leading-tight text-slate-400">
                Belum ada Face Group di objek ini. Sementara memakai seluruh permukaan.
              </div>
            )}
          </div>
        );
      }

      case 'curveSurfacePath':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.seed`}
              label="Seed"
              value={readNodeField(node, 'seed', 1042)}
              min={1}
              max={9999}
              step={1}
              onChangeLive={(v) => setNode(node, { seed: Math.round(v) })}
              formatValue={(v) => `#${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.segments`}
              label="Points"
              value={readNodeField(node, 'segments', 5)}
              min={2}
              max={12}
              step={1}
              onChangeLive={(v) => setNode(node, { segments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.reach`}
              label="Span"
              value={readNodeField(node, 'reach', 0.85)}
              min={0.2}
              max={1.0}
              step={0.02}
              onChangeLive={(v) => setNode(node, { reach: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.jitter`}
              label="Curve Bow"
              value={readNodeField(node, 'jitter', 0.3)}
              min={0}
              max={1.0}
              step={0.02}
              onChangeLive={(v) => setNode(node, { jitter: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.surfaceOffset`}
              label="Offset"
              value={readNodeField(node, 'surfaceOffset', 0.015)}
              min={0}
              max={0.2}
              step={0.005}
              onChangeLive={(v) => setNode(node, { surfaceOffset: v })}
              formatValue={(v) => v.toFixed(3)}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'curveSpawnFromPoints': {
        const dir = node.direction ?? [0, -1, 0];
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.height`}
              label="Length"
              value={readNodeField(node, 'height', 0.95)}
              min={0.1}
              max={4.0}
              step={0.05}
              onChangeLive={(v) => setNode(node, { height: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.segments`}
              label="Points"
              value={readNodeField(node, 'segments', 6)}
              min={2}
              max={16}
              step={1}
              onChangeLive={(v) => setNode(node, { segments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
              <AnimatableSlider
                key={`dir-${axis}`}
                id={`${anim}.dir${axis}`}
                label={`Dir ${axis}`}
                value={dir[idx]}
                min={-1}
                max={1}
                step={0.05}
                onChangeLive={(v) => {
                  const next: [number, number, number] = [...dir];
                  next[idx] = v;
                  setNode(node, { direction: next });
                }}
                labelWidthClass="w-16"
                valueWidthClass="w-10"
              />
            ))}
            <AnimatableSlider
              id={`${anim}.jitter`}
              label="Random"
              value={readNodeField(node, 'jitter', 0.25)}
              min={0}
              max={1.0}
              step={0.02}
              onChangeLive={(v) => setNode(node, { jitter: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.seed`}
              label="Seed"
              value={readNodeField(node, 'seed', 1042)}
              min={1}
              max={9999}
              step={1}
              onChangeLive={(v) => setNode(node, { seed: Math.round(v) })}
              formatValue={(v) => `#${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
          </div>
        );
      }

      case 'shrinkwrapCurve':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.surfaceOffset`}
              label="Offset"
              value={readNodeField(node, 'surfaceOffset', 0.02)}
              min={0}
              max={0.25}
              step={0.005}
              onChangeLive={(v) => setNode(node, { surfaceOffset: v })}
              formatValue={(v) => v.toFixed(3)}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'curvePreview': {
        const swatches = [
          { hex: '#22d3ee', label: 'Cyan' },
          { hex: '#facc15', label: 'Kuning' },
          { hex: '#f472b6', label: 'Magenta' },
          { hex: '#4ade80', label: 'Hijau' },
          { hex: '#fb923c', label: 'Oranye' },
        ];
        const activeColor = node.previewColor ?? '#22d3ee';
        const enabled = node.previewEnabled !== false;
        return (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setNode(node, { previewEnabled: !enabled })}
              className={`w-full min-h-[28px] rounded border text-[9px] font-semibold flex items-center justify-center gap-1 ${
                enabled
                  ? 'bg-yellow-500/20 border-yellow-300/60 text-yellow-100'
                  : 'bg-[#111720] border-white/10 text-slate-400'
              }`}
            >
              {enabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>{enabled ? 'Tampil di Viewport' : 'Tersembunyi'}</span>
            </button>
            <div className="flex items-center gap-1.5 pt-0.5">
              {swatches.map((s) => (
                <button
                  key={s.hex}
                  type="button"
                  title={s.label}
                  onClick={() => setNode(node, { previewColor: s.hex })}
                  className={`w-6 h-6 rounded-full border-2 transition-transform ${
                    activeColor.toLowerCase() === s.hex
                      ? 'border-white scale-110'
                      : 'border-white/20 opacity-80'
                  }`}
                  style={{ backgroundColor: s.hex }}
                />
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300">
              <input
                type="checkbox"
                checked={node.showPreviewPoints !== false}
                onChange={(e) => setNode(node, { showPreviewPoints: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Titik anchor
            </label>
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(node.showPreviewHandles)}
                onChange={(e) => setNode(node, { showPreviewHandles: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Handle Bezier
            </label>
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300">
              <input
                type="checkbox"
                checked={node.previewOnTop !== false}
                onChange={(e) => setNode(node, { previewOnTop: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Selalu di atas mesh (X-Ray)
            </label>
          </div>
        );
      }

      case 'rootButtress':
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {(['separate', 'welded'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setNode(node, { joinMode: mode })}
                  className={`min-h-[26px] rounded border text-[9px] font-semibold ${
                    (node.joinMode ?? 'separate') === mode
                      ? 'bg-orange-500/25 border-orange-400/50 text-orange-100'
                      : 'bg-[#111720] border-white/10 text-slate-400'
                  }`}
                >
                  {mode === 'separate' ? 'Terpisah' : 'Boolean'}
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
              onChangeLive={(v) => setNode(node, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.reach`}
              label="Reach"
              value={readNodeField(node, 'reach', 1.8)}
              min={1.0}
              max={3.5}
              step={0.05}
              onChangeLive={(v) => setNode(node, { reach: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.radialSegments`}
              label="Sides"
              value={readNodeField(node, 'radialSegments', 5)}
              min={4}
              max={8}
              step={1}
              onChangeLive={(v) => setNode(node, { radialSegments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'recursiveBranches':
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {(['separate', 'welded'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setNode(node, { joinMode: mode })}
                  className={`min-h-[26px] rounded border text-[9px] font-semibold ${
                    (node.joinMode ?? 'separate') === mode
                      ? 'bg-orange-500/25 border-orange-400/50 text-orange-100'
                      : 'bg-[#111720] border-white/10 text-slate-400'
                  }`}
                >
                  {mode === 'separate' ? 'Terpisah' : 'Boolean'}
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
              onChangeLive={(v) => setNode(node, { levels: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.count`}
              label="Count"
              value={readNodeField(node, 'count', 5)}
              min={2}
              max={8}
              step={1}
              onChangeLive={(v) => setNode(node, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.spreadDeg`}
              label="Spread"
              value={readNodeField(node, 'spreadDeg', 52)}
              min={15}
              max={88}
              step={1}
              onChangeLive={(v) => setNode(node, { spreadDeg: v })}
              formatValue={(v) => `${Math.round(v)}°`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.upward`}
              label="Upward"
              value={readNodeField(node, 'upward', 0.55)}
              min={-0.3}
              max={1.1}
              step={0.05}
              onChangeLive={(v) => setNode(node, { upward: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.droop`}
              label="Droop"
              value={readNodeField(node, 'droop', 0.1)}
              min={-0.35}
              max={0.35}
              step={0.02}
              onChangeLive={(v) => setNode(node, { droop: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.lengthRatio`}
              label="Len Ratio"
              value={readNodeField(node, 'lengthRatio', 0.64)}
              min={0.35}
              max={0.9}
              step={0.02}
              onChangeLive={(v) => setNode(node, { lengthRatio: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.radiusRatio`}
              label="Rad Ratio"
              value={readNodeField(node, 'radiusRatio', 0.68)}
              min={0.35}
              max={0.95}
              step={0.02}
              onChangeLive={(v) => setNode(node, { radiusRatio: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.radialSegments`}
              label="Sides"
              value={readNodeField(node, 'radialSegments', 7)}
              min={5}
              max={10}
              step={1}
              onChangeLive={(v) => setNode(node, { radialSegments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300 pt-0.5">
              <input
                type="checkbox"
                checked={node.includeTip !== false}
                onChange={(e) => setNode(node, { includeTip: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Titik daun puncak
            </label>
          </div>
        );

      case 'curveToMesh':
        return (
          <div className="space-y-1.5">
            <select
              value={node.curveProfile ?? 'flat'}
              onChange={(e) =>
                setNode(node, {
                  curveProfile: e.target.value as GeometryNode['curveProfile'],
                })
              }
              className="w-full min-h-[28px] rounded-md bg-[#111720] border border-white/10 px-2 text-[9px] text-slate-100"
            >
              <option value="flat">Profil: Flat (Hair Lock)</option>
              <option value="ribbon">Profil: Ribbon</option>
              <option value="plane">Profil: Plane</option>
              <option value="round">Profil: Round (Tube)</option>
              <option value="square">Profil: Square</option>
            </select>
            <AnimatableSlider
              id={`${anim}.curveExtrude`}
              label="Width"
              value={readNodeField(node, 'curveExtrude', 0.07)}
              min={0}
              max={0.4}
              step={0.005}
              onChangeLive={(v) => setNode(node, { curveExtrude: v })}
              formatValue={(v) => v.toFixed(3)}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.curveDepth`}
              label="Depth"
              value={readNodeField(node, 'curveDepth', 0.025)}
              min={0.005}
              max={0.2}
              step={0.005}
              onChangeLive={(v) => setNode(node, { curveDepth: v })}
              formatValue={(v) => v.toFixed(3)}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.curveTaper`}
              label="Tip Taper"
              value={readNodeField(node, 'curveTaper', 0.08)}
              min={0.02}
              max={1}
              step={0.02}
              onChangeLive={(v) => setNode(node, { curveTaper: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.curveResolution`}
              label="Resolusi"
              value={readNodeField(node, 'curveResolution', 8)}
              min={2}
              max={24}
              step={1}
              onChangeLive={(v) => setNode(node, { curveResolution: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.radialSegments`}
              label="Sides"
              value={readNodeField(node, 'radialSegments', 7)}
              min={4}
              max={12}
              step={1}
              onChangeLive={(v) => setNode(node, { radialSegments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300">
              <input
                type="checkbox"
                checked={node.capBottom !== false}
                onChange={(e) => setNode(node, { capBottom: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Tutup alas bawah
            </label>
          </div>
        );

      case 'pineTiers':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.count`}
              label="Tiers"
              value={readNodeField(node, 'count', 7)}
              min={3}
              max={10}
              step={1}
              onChangeLive={(v) => setNode(node, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.startT`}
              label="Start T"
              value={readNodeField(node, 'startT', 0.28)}
              min={0.05}
              max={0.6}
              step={0.02}
              onChangeLive={(v) => setNode(node, { startT: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.radialSegments`}
              label="Skirt"
              value={readNodeField(node, 'radialSegments', 12)}
              min={6}
              max={20}
              step={1}
              onChangeLive={(v) => setNode(node, { radialSegments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'curveToPoints':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.count`}
              label="Count"
              value={readNodeField(node, 'count', 7)}
              min={1}
              max={20}
              step={1}
              onChangeLive={(v) => setNode(node, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.radialCount`}
              label="Ring N"
              value={readNodeField(node, 'radialCount', 5)}
              min={1}
              max={10}
              step={1}
              onChangeLive={(v) => setNode(node, { radialCount: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.radialOffset`}
              label="Ring Off"
              value={readNodeField(node, 'radialOffset', 0.72)}
              min={0}
              max={2.0}
              step={0.05}
              onChangeLive={(v) => setNode(node, { radialOffset: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'distributeFoliage':
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {(['clusters', 'cards'] as const).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setNode(node, { leafStyle: style })}
                  className={`min-h-[26px] rounded border text-[9px] font-semibold ${
                    (node.leafStyle ?? 'clusters') === style
                      ? 'bg-lime-500/25 border-lime-400/50 text-lime-100'
                      : 'bg-[#111720] border-white/10 text-slate-400'
                  }`}
                >
                  {style === 'clusters' ? 'Cluster' : 'Kartu Daun'}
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
              onChangeLive={(v) => setNode(node, { size: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.density`}
              label="Density"
              value={readNodeField(node, 'density', 1.0)}
              min={0.3}
              max={2.2}
              step={0.05}
              onChangeLive={(v) => setNode(node, { density: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(node.droopCards)}
                onChange={(e) => setNode(node, { droopCards: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Daun menggantung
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
                  setNode(node, { location: next });
                }}
                labelWidthClass="w-12"
                valueWidthClass="w-10"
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
                  setNode(node, { rotation: next });
                }}
                formatValue={(v) => `${Math.round(v)}°`}
                labelWidthClass="w-12"
                valueWidthClass="w-10"
              />
            ))}
            <AnimatableSlider
              id={`${anim}.scaleAll`}
              label="Scale"
              value={scl[0]}
              min={0.1}
              max={3}
              step={0.05}
              onChangeLive={(v) => setNode(node, { scale: [v, v, v] })}
              labelWidthClass="w-12"
              valueWidthClass="w-10"
            />
          </div>
        );
      }

      case 'curveDisplace':
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {(['separate', 'welded'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setNode(node, { joinMode: mode })}
                  className={`min-h-[26px] rounded border text-[9px] font-semibold ${
                    (node.joinMode ?? 'separate') === mode
                      ? 'bg-sky-500/25 border-sky-400/50 text-sky-100'
                      : 'bg-[#111720] border-white/10 text-slate-400'
                  }`}
                >
                  {mode === 'separate' ? 'Terpisah' : 'Boolean'}
                </button>
              ))}
            </div>
            <AnimatableSlider
              id={`${anim}.rootFlare`}
              label="Flare"
              value={readNodeField(node, 'rootFlare', 0.65)}
              min={0}
              max={1.5}
              step={0.05}
              onChangeLive={(v) => setNode(node, { rootFlare: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.droop`}
              label="Sag / Droop"
              value={readNodeField(node, 'droop', 0.1)}
              min={-0.35}
              max={0.35}
              step={0.02}
              onChangeLive={(v) => setNode(node, { droop: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.radialSegments`}
              label="Sides"
              value={readNodeField(node, 'radialSegments', 6)}
              min={4}
              max={12}
              step={1}
              onChangeLive={(v) => setNode(node, { radialSegments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.noise`}
              label="Noise"
              value={readNodeField(node, 'noise', 0.15)}
              min={0}
              max={0.6}
              step={0.02}
              onChangeLive={(v) => setNode(node, { noise: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'repeatSplit':
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {(['separate', 'welded'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setNode(node, { joinMode: mode })}
                  className={`min-h-[26px] rounded border text-[9px] font-semibold ${
                    (node.joinMode ?? 'separate') === mode
                      ? 'bg-orange-500/25 border-orange-400/50 text-orange-100'
                      : 'bg-[#111720] border-white/10 text-slate-400'
                  }`}
                >
                  {mode === 'separate' ? 'Terpisah' : 'Boolean'}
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
              onChangeLive={(v) => setNode(node, { levels: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.count`}
              label="Count"
              value={readNodeField(node, 'count', 5)}
              min={2}
              max={8}
              step={1}
              onChangeLive={(v) => setNode(node, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.spreadDeg`}
              label="Spread"
              value={readNodeField(node, 'spreadDeg', 52)}
              min={15}
              max={88}
              step={1}
              onChangeLive={(v) => setNode(node, { spreadDeg: v })}
              formatValue={(v) => `${Math.round(v)}°`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.upward`}
              label="Upward"
              value={readNodeField(node, 'upward', 0.55)}
              min={-0.3}
              max={1.1}
              step={0.05}
              onChangeLive={(v) => setNode(node, { upward: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.lengthRatio`}
              label="Len Ratio"
              value={readNodeField(node, 'lengthRatio', 0.64)}
              min={0.35}
              max={0.9}
              step={0.02}
              onChangeLive={(v) => setNode(node, { lengthRatio: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.radiusRatio`}
              label="Rad Ratio"
              value={readNodeField(node, 'radiusRatio', 0.68)}
              min={0.35}
              max={0.95}
              step={0.02}
              onChangeLive={(v) => setNode(node, { radiusRatio: v })}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'radialScatter':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.count`}
              label="Count"
              value={readNodeField(node, 'count', 5)}
              min={2}
              max={20}
              step={1}
              onChangeLive={(v) => setNode(node, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.reach`}
              label="Radius"
              value={readNodeField(node, 'reach', 1.8)}
              min={0.2}
              max={5}
              step={0.05}
              onChangeLive={(v) => setNode(node, { reach: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.jitter`}
              label="Jitter"
              value={readNodeField(node, 'jitter', 0.35)}
              min={0}
              max={1}
              step={0.02}
              onChangeLive={(v) => setNode(node, { jitter: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'distributeOnMesh': {
        const distMode = node.distributeMode ?? 'faces';
        const distMethod = node.distributeMethod ?? 'random';
        const showMethod = distMode === 'faces' || distMode === 'edges';
        const showCount = showMethod && distMethod !== 'centers';
        const showMinDist = showMethod && distMethod === 'poisson';
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'faces', label: 'Face' },
                  { id: 'vertices', label: 'Vertex' },
                  { id: 'edges', label: 'Edge' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setNode(node, { distributeMode: m.id })}
                  className={`min-h-[26px] rounded border text-[9px] font-semibold transition-colors ${
                    distMode === m.id
                      ? 'bg-amber-500/25 border-amber-400/60 text-amber-100'
                      : 'bg-[#111720] border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {showMethod && (
              <select
                value={distMethod}
                onChange={(e) =>
                  setNode(node, {
                    distributeMethod: e.target.value as 'random' | 'centers' | 'poisson',
                  })
                }
                className="w-full min-h-[28px] rounded-md bg-[#111720] border border-white/10 px-2 text-[9px] text-slate-100"
              >
                <option value="random">
                  {distMode === 'faces' ? 'Acak (Area Face)' : 'Acak (Panjang Edge)'}
                </option>
                <option value="centers">
                  {distMode === 'faces' ? 'Tengah Face (Centroid)' : 'Tengah Edge (Midpoint)'}
                </option>
                <option value="poisson">
                  {distMode === 'faces' ? 'Poisson (Jarak Minimum)' : 'Berjarak Rata di Edge'}
                </option>
              </select>
            )}
            {showCount && (
              <AnimatableSlider
                id={`${anim}.count`}
                label="Count"
                value={readNodeField(node, 'count', 32)}
                min={1}
                max={400}
                step={1}
                onChangeLive={(v) => setNode(node, { count: Math.round(v) })}
                formatValue={(v) => `${Math.round(v)}`}
                labelWidthClass="w-14"
                valueWidthClass="w-10"
              />
            )}
            <AnimatableSlider
              id={`${anim}.density`}
              label="Density"
              value={readNodeField(node, 'density', 1.0)}
              min={0}
              max={showCount ? 2.5 : 1.0}
              step={0.05}
              onChangeLive={(v) => setNode(node, { density: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            {showMinDist && (
              <AnimatableSlider
                id={`${anim}.minDistance`}
                label="Min Dist"
                value={readNodeField(node, 'minDistance', 0.25)}
                min={0.05}
                max={2.0}
                step={0.02}
                onChangeLive={(v) => setNode(node, { minDistance: v })}
                labelWidthClass="w-14"
                valueWidthClass="w-10"
              />
            )}
            <AnimatableSlider
              id={`${anim}.normalOffset`}
              label="Offset"
              value={readNodeField(node, 'normalOffset', 0)}
              min={-1.0}
              max={1.0}
              step={0.02}
              onChangeLive={(v) => setNode(node, { normalOffset: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.seed`}
              label="Seed"
              value={readNodeField(node, 'seed', 1042)}
              min={1}
              max={9999}
              step={1}
              onChangeLive={(v) => setNode(node, { seed: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
          </div>
        );
      }

      case 'meshPrimitive':
        return (
          <div className="space-y-1.5">
            <select
              value={node.primitiveShape ?? 'icosphere'}
              onChange={(e) =>
                setNode(node, {
                  primitiveShape: e.target.value as GeometryNode['primitiveShape'],
                })
              }
              className="w-full min-h-[30px] rounded-md bg-[#111720] border border-white/10 px-2 text-[10px] text-slate-100"
            >
              <option value="icosphere">Icosphere / Puff</option>
              <option value="planeCard">Plane Card (UV)</option>
              <option value="coneSkirt">Cone Skirt</option>
              <option value="cylinder">Cylinder</option>
              <option value="cube">Cube</option>
            </select>
            <AnimatableSlider
              id={`${anim}.size`}
              label="Size"
              value={readNodeField(node, 'size', 0.65)}
              min={0.1}
              max={2.5}
              step={0.02}
              onChangeLive={(v) => setNode(node, { size: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.height`}
              label="Height"
              value={readNodeField(node, 'height', 0.85)}
              min={0.2}
              max={8}
              step={0.05}
              onChangeLive={(v) => setNode(node, { height: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.radialSegments`}
              label="Segments"
              value={readNodeField(node, 'radialSegments', 8)}
              min={4}
              max={20}
              step={1}
              onChangeLive={(v) => setNode(node, { radialSegments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.noise`}
              label="Noise"
              value={readNodeField(node, 'noise', 0.18)}
              min={0}
              max={0.6}
              step={0.02}
              onChangeLive={(v) => setNode(node, { noise: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'instanceOnPoints':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.size`}
              label="Scale"
              value={readNodeField(node, 'size', 0.68)}
              min={0.1}
              max={2.0}
              step={0.02}
              onChangeLive={(v) => setNode(node, { size: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.density`}
              label="Density"
              value={readNodeField(node, 'density', 1.0)}
              min={0.1}
              max={2.2}
              step={0.05}
              onChangeLive={(v) => setNode(node, { density: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.jitter`}
              label="Jitter"
              value={readNodeField(node, 'jitter', 0.45)}
              min={0}
              max={1}
              step={0.02}
              onChangeLive={(v) => setNode(node, { jitter: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(node.alignToNormal)}
                onChange={(e) => setNode(node, { alignToNormal: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Ikuti normal permukaan
            </label>
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(node.droopCards)}
                onChange={(e) => setNode(node, { droopCards: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Miring ke bawah (droop)
            </label>
          </div>
        );

      case 'setPivot': {
        const pivotU = readNodeField(node, 'pivotU', 0.5);
        const pivotV = readNodeField(node, 'pivotV', 0);
        const axisAngleDeg = readNodeField(node, 'axisAngleDeg', 0);
        const tiltDeg = readNodeField(node, 'tiltDeg', 0);
        const selectedBlock = node.imageBlockId
          ? imageBlocks.find((img) => img.id === node.imageBlockId)
          : undefined;
        const previewUrl = selectedBlock?.dataUrl || defaultLeafImageUrl;
        return (
          <div className="space-y-1.5">
            <select
              value={node.imageBlockId ?? ''}
              onChange={(e) => setNode(node, { imageBlockId: e.target.value || undefined })}
              className="w-full min-h-[28px] rounded-md bg-[#111720] border border-white/10 px-2 text-[9px] text-slate-100"
            >
              <option value="">Auto (Material objek)</option>
              {imageBlocks.map((img) => (
                <option key={img.id} value={img.id}>
                  {img.name}
                </option>
              ))}
            </select>
            <PivotImagePicker
              imageUrl={previewUrl}
              pivotU={pivotU}
              pivotV={pivotV}
              axisAngleDeg={axisAngleDeg}
              onChange={(patch) => setNode(node, patch)}
            />
            <AnimatableSlider
              id={`${anim}.pivotU`}
              label="Pivot X"
              value={pivotU}
              min={0}
              max={1}
              step={0.01}
              onChangeLive={(v) => setNode(node, { pivotU: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.pivotV`}
              label="Pivot Y"
              value={pivotV}
              min={0}
              max={1}
              step={0.01}
              onChangeLive={(v) => setNode(node, { pivotV: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.axisAngleDeg`}
              label="Axis"
              value={axisAngleDeg}
              min={-180}
              max={180}
              step={1}
              onChangeLive={(v) => setNode(node, { axisAngleDeg: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}°`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.tiltDeg`}
              label="Tilt"
              value={tiltDeg}
              min={-180}
              max={180}
              step={1}
              onChangeLive={(v) => setNode(node, { tiltDeg: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}°`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
            <div className="text-[8px] leading-tight text-slate-400">
              Tilt: 0° = sejajar atas, 90° = mendatar, 180° = turun
            </div>
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300">
              <input
                type="checkbox"
                checked={node.alignToNormal !== false}
                onChange={(e) => setNode(node, { alignToNormal: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Ikuti arah cabang (Normal)
            </label>
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300">
              <input
                type="checkbox"
                checked={node.lockPivotOrigin !== false}
                onChange={(e) => setNode(node, { lockPivotOrigin: e.target.checked })}
                className="rounded border-white/20 bg-[#141922]"
              />
              Kunci pangkal (tanpa melayang)
            </label>
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <NodeStackEditor<GeometryNode, GeometryLink>
      title="Geometry Node Workspace"
      subtitle={
        sharedObjects.length > 1
          ? `Procedural graph · ${sharedObjects.length} objek terhubung`
          : 'Node graph · Procedural geometry'
      }
      icon={<GitBranch className="w-5 h-5" />}
      iconContainerClassName="bg-cyan-500/15 border border-cyan-400/30 text-cyan-300"
      objectSelectAriaLabel="Pilih objek Geometry Nodes"
      closeAriaLabel="Tutup Geometry Nodes"
      objects={objects}
      activeObject={object}
      renderObjectOptionLabel={(o) =>
        `${o.name}${
          o.geometryOutputRole === 'primary'
            ? ' [Output: Primary]'
            : o.geometryOutputRole === 'secondary'
            ? ' [Output: Secondary]'
            : ''
        }`
      }
      onSelectObject={onSelectObject}
      onClose={onClose}
      headerActions={
        <div className="flex items-center gap-1.5 shrink-0">
          {nodes.length > 0 && onToggleModifier && (
            <button
              type="button"
              onClick={() => onToggleModifier(!modifierEnabled)}
              title={
                modifierEnabled
                  ? 'Nonaktifkan modifier sementara (lihat mesh dasar)'
                  : 'Aktifkan modifier non-destruktif'
              }
              className={`min-h-[38px] px-2.5 rounded-lg border text-[10px] font-semibold flex items-center gap-1 transition-colors ${
                modifierEnabled
                  ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                  : 'bg-[#252c37] border-white/10 text-slate-400'
              }`}
            >
              {modifierEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{modifierEnabled ? 'Aktif' : 'Nonaktif'}</span>
            </button>
          )}
          {nodes.length > 0 && modifierEnabled && onApplyModifier && (
            <button
              type="button"
              onClick={onApplyModifier}
              title="Apply modifier permanen ke mesh dasar"
              className="min-h-[38px] px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[10px] font-semibold flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Apply</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setBlocksOpen((v) => !v)}
            className="min-h-[38px] px-2.5 rounded-lg bg-[#252c37] hover:bg-[#2f3846] border border-white/10 text-sky-200 text-[10px] font-semibold flex items-center gap-1"
          >
            <Database className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Data-Blocks</span>
          </button>
          {nodes.length > 0 && (
            <button
              type="button"
              onClick={shuffleGraphSeed}
              title="Acak seed"
              className="w-9 h-[38px] rounded-lg bg-[#252c37] hover:bg-[#2f3846] border border-white/10 text-emerald-200 flex items-center justify-center"
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      }
      headerExtra={
        blocksOpen ? (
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
                {savedGeoBlocks.map((b) => {
                  const blockData = b.data as Partial<GeometryNodeGraphData> | undefined;
                  const ownerId =
                    normalizeAddonId(blockData?.sourceAddonId) ??
                    (Array.isArray(blockData?.nodes)
                      ? resolveGraphAddonId(blockData.nodes)
                      : undefined);
                  const ownerDisabled = ownerId
                    ? !isAddonEnabled(addonsState, ownerId)
                    : false;
                  return (
                    <div
                      key={b.id}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${
                        ownerDisabled
                          ? 'bg-[#19202b]/60 border-amber-400/25 opacity-70'
                          : 'bg-[#19202b] border-white/10'
                      }`}
                    >
                      <GitBranch className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span className="text-[11px] text-slate-200 truncate flex-1 flex items-center gap-1.5">
                        <span className="truncate">{b.name}</span>
                        {ownerId && (
                          <span
                            title={`Dari add-on: ${getAddonLabel(ownerId)}${
                              ownerDisabled ? ' (Nonaktif)' : ''
                            }`}
                            className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[8px] font-semibold shrink-0 border ${
                              ownerDisabled
                                ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                                : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                            }`}
                          >
                            <Puzzle className="w-2.5 h-2.5" />
                            {ownerDisabled && <span>Nonaktif</span>}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        disabled={ownerDisabled}
                        onClick={() => handleLoadDataBlock(b.id, b.name, b.data)}
                        className="min-h-[26px] px-2 rounded bg-cyan-500/20 text-cyan-200 disabled:opacity-35 disabled:cursor-not-allowed text-[10px] font-semibold"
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
                  );
                })}
              </div>
            )}
          </div>
        ) : null
      }
      nodes={nodes}
      links={links}
      onCommitGraph={(nextNodes, nextLinks, toastMessage) =>
        commit(nextNodes, nextLinks, { toastMessage })
      }
      createNode={(rawType) => createDefaultGeometryNode(rawType as GeometryNodeType)}
      isOutputNode={(node) => node.type === 'groupOutput'}
      singletonOutputType="groupOutput"
      stackIdPrefix="geo-stack-"
      linkGroupIdPrefix="geo-link-group-"
      cloneNodeId={(node) => `geo-${node.type}-copy-${Date.now()}`}
      makeLink={(fromNodeId, fromSocket, toNodeId, toSocket) => ({
        id: `gl-${fromNodeId}-${fromSocket}-${toNodeId}-${toSocket}`,
        fromNodeId,
        fromSocket,
        toNodeId,
        toSocket,
      })}
      allowRename
      onRenameNode={(node, nextName) => setNode(node, { name: nextName })}
      categories={visibleCategories}
      getNodeBorderClass={(node) => GEOMETRY_NODE_COLORS[node.type]}
      getInputs={(node) => GEOMETRY_NODE_INPUTS[node.type] ?? []}
      getOutputs={(node) => GEOMETRY_NODE_OUTPUTS[node.type] ?? []}
      getSocketDotClass={(kind) =>
        GEOMETRY_SOCKET_DOT_CLASS[kind as GeometrySocketKind] ?? 'bg-slate-400'
      }
      isSocketCompatible={(fromKind, toKind) =>
        Boolean(KIND_COMPAT[toKind as GeometrySocketKind]?.includes(fromKind as GeometrySocketKind))
      }
      getNodeAddonInfo={(node) => {
        const ownerId = GEOMETRY_NODE_ADDON_OWNER[node.type];
        if (!ownerId) return null;
        return {
          addonId: ownerId,
          name: getAddonLabel(ownerId),
          disabled: !isAddonEnabled(addonsState, ownerId),
        };
      }}
      getObjectAddonInfo={(obj) => {
        const ownerId = resolveObjectAddonId(obj);
        if (!ownerId) return null;
        return {
          addonId: ownerId,
          name: getAddonLabel(ownerId),
          disabled: !isAddonEnabled(addonsState, ownerId),
        };
      }}
      onPrepareChildGraph={createChildGraphForParentedNode}
      syncParentPatch={syncParentPatchToChildNodes}
      sidebarExtra={
        <section className="mt-2.5 rounded-lg border border-emerald-400/25 bg-emerald-500/10 p-2 space-y-1.5">
          <div className="text-[9px] uppercase tracking-wider text-emerald-200 font-bold flex items-center gap-1">
            {treeEnabled ? (
              <>
                <Puzzle className="w-3 h-3 shrink-0" />
                <span>Preset Pohon (Nodes)</span>
              </>
            ) : (
              <span>Graph Template</span>
            )}
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
            {treeEnabled &&
              TREE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={!object}
                  onClick={() => applyTreePreset(preset.id)}
                  className="min-h-[34px] rounded-md bg-[#1c2330] hover:bg-[#252f40] border border-white/10 text-slate-200 text-[10px] font-semibold flex items-center gap-1.5 px-2 disabled:opacity-40"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: preset.swatch }}
                  />
                  <span className="truncate flex-1 text-left">{preset.label}</span>
                  <Puzzle className="w-2.5 h-2.5 text-emerald-300 shrink-0" />
                </button>
              ))}
            <button
              type="button"
              disabled={!object}
              onClick={applyAnimeHairPreset}
              className="min-h-[34px] rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-100 text-[10px] font-semibold flex items-center gap-1.5 px-2 disabled:opacity-40"
            >
              <span className="w-2 h-2 rounded-full bg-cyan-300 shrink-0" />
              <span className="truncate flex-1 text-left">Anime Hair</span>
            </button>
            <button
              type="button"
              disabled={!object}
              onClick={applyBlankGraph}
              className="min-h-[34px] rounded-md bg-[#181f28] hover:bg-[#252f40] border border-white/10 text-slate-400 text-[10px] font-semibold disabled:opacity-40"
            >
              Graph Kosong
            </button>
          </div>
        </section>
      }
      mainTopBanner={
        sharedObjects.length > 1 ? (
          <label className="mb-3 flex items-center gap-2 rounded-xl bg-cyan-500/10 border border-cyan-400/25 px-3 py-2 text-[11px] text-cyan-100">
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
        ) : null
      }
      emptyState={
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#151b24] p-6 text-center space-y-3">
          <GitBranch className="w-8 h-8 text-cyan-400/70 mx-auto" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-100">
              Objek ini belum memiliki Geometry Nodes
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              {treeEnabled
                ? 'Muat contoh pohon prosedural (sudah terpecah menjadi node kurva, akar, cabang, & daun) atau mulai dari graph kosong.'
                : 'Mulai membangun node geometry prosedural dari graph kosong.'}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {treeEnabled && (
              <button
                type="button"
                onClick={() => applyTreePreset('fantasy_oak')}
                className="min-h-[38px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
              >
                <Puzzle className="w-3.5 h-3.5" />
                Muat Tree Oak (Nodes)
              </button>
            )}
            <button
              type="button"
              onClick={applyAnimeHairPreset}
              className="min-h-[38px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
            >
              Anime Hair (Nodes)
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
      }
      renderNodeControls={(node, { patchNode }) => renderNodeControls(node, patchNode)}
      footerContent={
        <div className="shrink-0 px-3 py-2 border-t border-white/10 bg-[#181d26] flex items-center justify-between gap-2 text-[10px] text-slate-400">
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
              onClick={() =>
                commit(nodes, links, {
                  toastMessage: 'Geometry Nodes dievaluasi ulang',
                })
              }
              className="shrink-0 min-h-[30px] px-2.5 rounded-lg bg-[#252c37] hover:bg-[#2f3846] border border-white/10 text-emerald-200 font-semibold flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              Evaluate
            </button>
          )}
        </div>
      }
    />
  );
};
