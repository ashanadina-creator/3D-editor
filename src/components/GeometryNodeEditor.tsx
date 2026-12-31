import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Database, Eye, EyeOff, GitBranch, Puzzle, RefreshCw, Shuffle, Trash2 } from 'lucide-react';
import {
  GeometryLink,
  GeometryNode,
  GeometryNodeGraphData,
  GeometryNodeType,
  GeometrySocketKind,
  RepeatZoneItem,
  SceneObject,
} from '../engine/types';
import {
  createAnimeHairGeometryNodeGraph,
  createAnimeHairV2GeometryNodeGraph,
  createBlankGeometryNodeGraph,
  createChildGraphForParentedNode,
  createDefaultGeometryNode,
  createRepeatLogicDemoGraph,
  createTreeGeometryNodeGraph,
  evaluateGeometryNodeGraphAsync,
  findParentRepeatZone,
  GEOMETRY_NODE_ADDON_OWNER,
  GEOMETRY_NODE_COLORS,
  GEOMETRY_NODE_GROUPS,
  GEOMETRY_SOCKET_DOT_CLASS,
  GeometryEvalResult,
  getCachedGeometryEval,
  getGeometryNodeInputs,
  getGeometryNodeOutputs,
  getRepeatZoneItems,
  isHeavyGeometryGraph,
  resolveGraphAddonId,
  resolveObjectAddonId,
  syncParentPatchToChildNodes,
} from '../engine/geometryNodes';
import { useGlobalLoading } from './GlobalLoadingOverlay';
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
  number: ['number', 'boolean'],
  vector: ['vector'],
  boolean: ['boolean', 'number'],
};

const REPEAT_SOCKET_KINDS: { value: GeometrySocketKind; label: string }[] = [
  { value: 'geometry', label: 'Geometry' },
  { value: 'curve', label: 'Curve' },
  { value: 'points', label: 'Points' },
  { value: 'number', label: 'Float' },
  { value: 'vector', label: 'Vector' },
  { value: 'boolean', label: 'Boolean' },
];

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
  const { runWithLoading } = useGlobalLoading();
  const dataBlockActions = useDataBlockActions();
  const allBlocks = useDataBlocks();
  const [imageBlocks] = useImageDataBlocks();
  const commitSeqRef = useRef(0);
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

  const [stats, setStats] = useState<GeometryEvalResult['stats'] | null>(() =>
    nodes.length
      ? getCachedGeometryEval(nodes, links, object?.mesh, object?.faceGroups)?.stats ?? null
      : null
  );

  useEffect(() => {
    if (!nodes.length) {
      setStats(null);
      return;
    }
    const cached = getCachedGeometryEval(nodes, links, object?.mesh, object?.faceGroups);
    if (cached) {
      setStats(cached.stats);
      return;
    }
    let cancelled = false;
    const seq = ++commitSeqRef.current;
    const heavy = isHeavyGeometryGraph(nodes);
    void runWithLoading(
      {
        label: 'Evaluasi Geometry Nodes',
        detail: `Menyiapkan ${nodes.length} node…`,
        progress: 5,
        delayMs: heavy ? 0 : 120,
      },
      async (report) => {
        try {
          const evalRes = await evaluateGeometryNodeGraphAsync(nodes, links, object?.mesh, {
            faceGroups: object?.faceGroups,
            onProgress: ({ progress, label, detail }) => report(progress, detail, label),
          });
          if (!cancelled && seq === commitSeqRef.current) {
            setStats(evalRes.stats);
          }
        } catch {
          if (!cancelled && seq === commitSeqRef.current) {
            setStats(null);
          }
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [nodes, links, object?.mesh, object?.faceGroups, runWithLoading]);

  const commit = (
    nextNodes: GeometryNode[],
    nextLinks: GeometryLink[],
    opts?: { blockId?: string; toastMessage?: string; forceOverlay?: boolean }
  ) => {
    if (!object) return;
    const targetObj = object;
    const nextBlockId = opts?.blockId ?? blockId;
    const pushChanges = () => {
      onCommitGraph(targetObj.id, nextNodes, nextLinks, {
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

    if (nextNodes.length === 0) {
      setStats(null);
      pushChanges();
      return;
    }

    const seq = ++commitSeqRef.current;
    const heavy = Boolean(opts?.forceOverlay) || isHeavyGeometryGraph(nextNodes);
    void runWithLoading(
      {
        label: opts?.toastMessage ? 'Memuat Geometry Nodes' : 'Evaluasi Geometry Nodes',
        detail: `Menyiapkan ${nextNodes.length} node…`,
        progress: 5,
        delayMs: heavy ? 0 : 120,
      },
      async (report) => {
        try {
          const evalRes = await evaluateGeometryNodeGraphAsync(
            nextNodes,
            nextLinks,
            targetObj.mesh,
            {
              faceGroups: targetObj.faceGroups,
              onProgress: ({ progress, label, detail }) => report(progress, detail, label),
            }
          );
          if (seq !== commitSeqRef.current) return;
          setStats(evalRes.stats);
          pushChanges();
        } catch (err) {
          console.error('Geometry node evaluation failed:', err);
          if (seq === commitSeqRef.current) {
            onNotify?.('Evaluasi Geometry Nodes gagal — periksa koneksi node');
          }
        }
      }
    );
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
      forceOverlay: true,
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
      forceOverlay: true,
    });
  };

  const applyAnimeHairV2Preset = () => {
    const defaultGroup = object?.faceGroups?.find((g) => g.faceIds.length > 0);
    const graph = createAnimeHairV2GeometryNodeGraph({
      seed: Math.floor(Math.random() * 9000) + 100,
      faceGroupId: defaultGroup?.id ?? '',
      faceGroupName: defaultGroup?.name ?? '',
      strandLength: 0.95,
      pointsPerCurve: 6,
    });
    commit(graph.nodes, graph.links, {
      toastMessage: 'Preset "Prosedural Anime Hair v2" dimuat',
      forceOverlay: true,
    });
  };

  const applyRepeatDemoPreset = () => {
    const graph = createRepeatLogicDemoGraph();
    commit(graph.nodes, graph.links, {
      toastMessage: 'Demo "Repeat + Switch + Compare" dimuat',
      forceOverlay: true,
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

      case 'geoSeed':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.seed`}
              label="Seed"
              value={readNodeField(node, 'seed', 1042)}
              min={1}
              max={99999}
              step={1}
              onChangeLive={(v) => setNode(node, { seed: Math.max(1, Math.round(v)) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-12"
              valueWidthClass="w-12"
            />
            <button
              type="button"
              onClick={() => setNode(node, { seed: Math.floor(Math.random() * 99998) + 1 })}
              className="w-full min-h-[30px] rounded-md bg-emerald-500/15 active:bg-emerald-500/25 border border-emerald-400/30 text-[10px] font-medium text-emerald-200 flex items-center justify-center gap-1.5"
            >
              <Shuffle className="w-3 h-3" />
              Shuffle Seed
            </button>
          </div>
        );

      case 'geoRandomValue': {
        const dt = node.randomDataType ?? 'float';
        const vecMin = node.vectorA ?? [0, 0, 0];
        const vecMax = node.vectorB ?? [1, 1, 1];
        return (
          <div className="space-y-1.5">
            <select
              value={dt}
              onChange={(e) =>
                setNode(node, {
                  randomDataType: e.target.value as GeometryNode['randomDataType'],
                })
              }
              className="w-full min-h-[30px] rounded-md bg-[#111720] border border-white/10 px-2 text-[10px] text-slate-100"
            >
              <option value="float">Type: Float</option>
              <option value="int">Type: Integer</option>
              <option value="vector">Type: Vector</option>
              <option value="boolean">Type: Boolean</option>
            </select>
            {(dt === 'float' || dt === 'int') && (
              <>
                <AnimatableSlider
                  id={`${anim}.value`}
                  label="Min"
                  value={readNodeField(node, 'value', 0)}
                  min={-20}
                  max={50}
                  step={dt === 'int' ? 1 : 0.05}
                  onChangeLive={(v) => setNode(node, { value: dt === 'int' ? Math.round(v) : v })}
                  formatValue={(v) => (dt === 'int' ? `${Math.round(v)}` : v.toFixed(2))}
                  labelWidthClass="w-12"
                  valueWidthClass="w-11"
                />
                <AnimatableSlider
                  id={`${anim}.valueB`}
                  label="Max"
                  value={readNodeField(node, 'valueB', 1)}
                  min={-20}
                  max={50}
                  step={dt === 'int' ? 1 : 0.05}
                  onChangeLive={(v) => setNode(node, { valueB: dt === 'int' ? Math.round(v) : v })}
                  formatValue={(v) => (dt === 'int' ? `${Math.round(v)}` : v.toFixed(2))}
                  labelWidthClass="w-12"
                  valueWidthClass="w-11"
                />
              </>
            )}
            {dt === 'boolean' && (
              <AnimatableSlider
                id={`${anim}.randomProbability`}
                label="Prob"
                value={readNodeField(node, 'randomProbability', 0.5)}
                min={0}
                max={1}
                step={0.01}
                onChangeLive={(v) => setNode(node, { randomProbability: v })}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                labelWidthClass="w-12"
                valueWidthClass="w-11"
              />
            )}
            {dt === 'vector' && (
              <div className="space-y-1">
                {(['Min', 'Max'] as const).map((which) => {
                  const vec = which === 'Min' ? vecMin : vecMax;
                  return (
                    <div key={which} className="grid grid-cols-[24px_1fr_1fr_1fr] items-center gap-1">
                      <span className="text-[9px] text-slate-400 font-semibold">{which}</span>
                      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                        <input
                          key={axis}
                          type="number"
                          step="0.1"
                          value={vec[idx]}
                          onChange={(e) => {
                            const next: [number, number, number] = [...vec];
                            const parsed = parseFloat(e.target.value);
                            next[idx] = Number.isFinite(parsed) ? parsed : 0;
                            setNode(node, which === 'Min' ? { vectorA: next } : { vectorB: next });
                          }}
                          className="w-full min-h-[28px] rounded bg-[#111720] border border-white/10 px-1 text-[9px] text-slate-100 text-center"
                          aria-label={`Random ${which} ${axis}`}
                        />
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
            <AnimatableSlider
              id={`${anim}.randomId`}
              label="ID"
              value={readNodeField(node, 'randomId', 0)}
              min={0}
              max={64}
              step={1}
              onChangeLive={(v) => setNode(node, { randomId: Math.max(0, Math.round(v)) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-12"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.seed`}
              label="Seed"
              value={readNodeField(node, 'seed', 1042)}
              min={1}
              max={99999}
              step={1}
              onChangeLive={(v) => setNode(node, { seed: Math.max(1, Math.round(v)) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-12"
              valueWidthClass="w-11"
            />
          </div>
        );
      }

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
              min={-10}
              max={180}
              step={0.02}
              onChangeLive={(v) => setNode(node, { valueB: v })}
              labelWidthClass="w-14"
              valueWidthClass="w-11"
            />
          </div>
        );

      case 'compareNode': {
        const dt = node.compareDataType ?? 'float';
        const op = node.compareOp ?? 'greaterThan';
        const vMode = node.compareVectorMode ?? 'element';
        const vecA = node.vectorA ?? [0, 0, 0];
        const vecB = node.vectorB ?? [0, 0, 0];
        const showEpsilon =
          (dt === 'float' || (dt === 'vector' && vMode !== 'dotProduct' && vMode !== 'direction')) &&
          (op === 'equal' || op === 'notEqual');
        return (
          <div className="space-y-1.5">
            <select
              value={dt}
              onChange={(e) =>
                setNode(node, {
                  compareDataType: e.target.value as GeometryNode['compareDataType'],
                })
              }
              className="w-full min-h-[28px] rounded-md bg-[#111720] border border-pink-400/25 px-2 text-[10px] text-slate-100"
            >
              <option value="float">Type: Float</option>
              <option value="int">Type: Integer</option>
              <option value="vector">Type: Vector</option>
            </select>
            {dt === 'vector' && (
              <select
                value={vMode}
                onChange={(e) =>
                  setNode(node, {
                    compareVectorMode: e.target.value as GeometryNode['compareVectorMode'],
                  })
                }
                className="w-full min-h-[28px] rounded-md bg-[#111720] border border-white/10 px-2 text-[10px] text-slate-100"
              >
                <option value="element">Element-wise</option>
                <option value="length">Length</option>
                <option value="average">Average</option>
                <option value="dotProduct">Dot Product</option>
                <option value="direction">Direction (Angle)</option>
              </select>
            )}
            <select
              value={op}
              onChange={(e) =>
                setNode(node, {
                  compareOp: e.target.value as GeometryNode['compareOp'],
                })
              }
              className="w-full min-h-[28px] rounded-md bg-[#111720] border border-white/10 px-2 text-[10px] text-slate-100"
            >
              <option value="lessThan">Less Than (&lt;)</option>
              <option value="lessEqual">Less or Equal (≤)</option>
              <option value="greaterThan">Greater Than (&gt;)</option>
              <option value="greaterEqual">Greater or Equal (≥)</option>
              <option value="equal">Equal (=)</option>
              <option value="notEqual">Not Equal (≠)</option>
            </select>
            {dt !== 'vector' ? (
              <>
                <AnimatableSlider
                  id={`${anim}.value`}
                  label="A"
                  value={readNodeField(node, 'value', 0)}
                  min={-20}
                  max={20}
                  step={dt === 'int' ? 1 : 0.05}
                  onChangeLive={(v) => setNode(node, { value: dt === 'int' ? Math.round(v) : v })}
                  formatValue={(v) => (dt === 'int' ? `${Math.round(v)}` : v.toFixed(2))}
                  labelWidthClass="w-10"
                  valueWidthClass="w-11"
                />
                <AnimatableSlider
                  id={`${anim}.valueB`}
                  label="B"
                  value={readNodeField(node, 'valueB', 0)}
                  min={-20}
                  max={20}
                  step={dt === 'int' ? 1 : 0.05}
                  onChangeLive={(v) => setNode(node, { valueB: dt === 'int' ? Math.round(v) : v })}
                  formatValue={(v) => (dt === 'int' ? `${Math.round(v)}` : v.toFixed(2))}
                  labelWidthClass="w-10"
                  valueWidthClass="w-11"
                />
              </>
            ) : (
              <div className="space-y-1">
                {(['A', 'B'] as const).map((which) => {
                  const vec = which === 'A' ? vecA : vecB;
                  return (
                    <div key={which} className="grid grid-cols-[16px_1fr_1fr_1fr] items-center gap-1">
                      <span className="text-[9px] text-slate-400 font-semibold">{which}</span>
                      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                        <input
                          key={axis}
                          type="number"
                          step="0.1"
                          value={vec[idx]}
                          onChange={(e) => {
                            const next: [number, number, number] = [...vec];
                            next[idx] = Number.isFinite(parseFloat(e.target.value))
                              ? parseFloat(e.target.value)
                              : 0;
                            setNode(node, which === 'A' ? { vectorA: next } : { vectorB: next });
                          }}
                          className="w-full min-h-[26px] rounded bg-[#111720] border border-white/10 px-1 text-[9px] text-slate-100 text-center"
                          aria-label={`Vector ${which} ${axis}`}
                        />
                      ))}
                    </div>
                  );
                })}
                {vMode === 'dotProduct' && (
                  <AnimatableSlider
                    id={`${anim}.compareC`}
                    label="C"
                    value={readNodeField(node, 'compareC', 0)}
                    min={-5}
                    max={5}
                    step={0.05}
                    onChangeLive={(v) => setNode(node, { compareC: v })}
                    labelWidthClass="w-10"
                    valueWidthClass="w-11"
                  />
                )}
                {vMode === 'direction' && (
                  <AnimatableSlider
                    id={`${anim}.compareAngleDeg`}
                    label="Angle"
                    value={readNodeField(node, 'compareAngleDeg', 5)}
                    min={0}
                    max={180}
                    step={1}
                    onChangeLive={(v) => setNode(node, { compareAngleDeg: v })}
                    formatValue={(v) => `${Math.round(v)}°`}
                    labelWidthClass="w-12"
                    valueWidthClass="w-10"
                  />
                )}
              </div>
            )}
            {showEpsilon && (
              <AnimatableSlider
                id={`${anim}.compareEpsilon`}
                label="Epsilon"
                value={readNodeField(node, 'compareEpsilon', 0.001)}
                min={0}
                max={1}
                step={0.001}
                onChangeLive={(v) => setNode(node, { compareEpsilon: v })}
                formatValue={(v) => v.toFixed(3)}
                labelWidthClass="w-14"
                valueWidthClass="w-11"
              />
            )}
          </div>
        );
      }

      case 'switchNode': {
        const dt: GeometrySocketKind = node.switchDataType ?? 'geometry';
        const sw = Boolean(node.switchValue);
        const vecF = node.vectorA ?? [0, 0, 0];
        const vecT = node.vectorB ?? [1, 1, 1];
        return (
          <div className="space-y-1.5">
            <select
              value={dt}
              onChange={(e) =>
                setNode(node, {
                  switchDataType: e.target.value as GeometrySocketKind,
                })
              }
              className="w-full min-h-[28px] rounded-md bg-[#111720] border border-rose-400/25 px-2 text-[10px] text-slate-100"
            >
              {REPEAT_SOCKET_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  Type: {k.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setNode(node, { switchValue: !sw })}
              className={`w-full min-h-[28px] rounded-md border text-[10px] font-semibold transition-colors ${
                sw
                  ? 'bg-pink-500/25 border-pink-400/60 text-pink-100'
                  : 'bg-[#111720] border-white/10 text-slate-300'
              }`}
            >
              Switch (Default): {sw ? 'TRUE' : 'FALSE'}
            </button>
            {dt === 'number' && (
              <>
                <AnimatableSlider
                  id={`${anim}.value`}
                  label="False"
                  value={readNodeField(node, 'value', 0)}
                  min={-10}
                  max={10}
                  step={0.05}
                  onChangeLive={(v) => setNode(node, { value: v })}
                  labelWidthClass="w-12"
                  valueWidthClass="w-11"
                />
                <AnimatableSlider
                  id={`${anim}.valueB`}
                  label="True"
                  value={readNodeField(node, 'valueB', 1)}
                  min={-10}
                  max={10}
                  step={0.05}
                  onChangeLive={(v) => setNode(node, { valueB: v })}
                  labelWidthClass="w-12"
                  valueWidthClass="w-11"
                />
              </>
            )}
            {dt === 'boolean' && (
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => setNode(node, { boolFalse: !(node.boolFalse ?? false) })}
                  className={`min-h-[26px] rounded border text-[9px] font-semibold ${
                    node.boolFalse
                      ? 'bg-pink-500/20 border-pink-400/50 text-pink-100'
                      : 'bg-[#111720] border-white/10 text-slate-400'
                  }`}
                >
                  F: {node.boolFalse ? 'True' : 'False'}
                </button>
                <button
                  type="button"
                  onClick={() => setNode(node, { boolTrue: !(node.boolTrue ?? true) })}
                  className={`min-h-[26px] rounded border text-[9px] font-semibold ${
                    node.boolTrue ?? true
                      ? 'bg-pink-500/20 border-pink-400/50 text-pink-100'
                      : 'bg-[#111720] border-white/10 text-slate-400'
                  }`}
                >
                  T: {node.boolTrue ?? true ? 'True' : 'False'}
                </button>
              </div>
            )}
            {dt === 'vector' && (
              <div className="space-y-1">
                {(['F', 'T'] as const).map((which) => {
                  const vec = which === 'F' ? vecF : vecT;
                  return (
                    <div key={which} className="grid grid-cols-[14px_1fr_1fr_1fr] items-center gap-1">
                      <span className="text-[9px] text-slate-400 font-semibold">{which}</span>
                      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                        <input
                          key={axis}
                          type="number"
                          step="0.1"
                          value={vec[idx]}
                          onChange={(e) => {
                            const next: [number, number, number] = [...vec];
                            next[idx] = Number.isFinite(parseFloat(e.target.value))
                              ? parseFloat(e.target.value)
                              : 0;
                            setNode(node, which === 'F' ? { vectorA: next } : { vectorB: next });
                          }}
                          className="w-full min-h-[26px] rounded bg-[#111720] border border-white/10 px-1 text-[9px] text-slate-100 text-center"
                          aria-label={`Switch ${which} ${axis}`}
                        />
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      }

      case 'repeatZone': {
        const items = getRepeatZoneItems(node);
        const iters = Math.round(readNodeField(node, 'iterations', 3));
        const hasInspect = typeof node.inspectionIndex === 'number' && node.inspectionIndex >= 0;
        const addItem = () => {
          const nextNum = items.length + 1;
          const newId = `item_${Date.now().toString(36)}_${nextNum}`;
          const nextItems: RepeatZoneItem[] = [
            ...items,
            { id: newId, name: `Value ${nextNum}`, kind: 'number' },
          ];
          setNode(node, { repeatItems: nextItems });
        };
        const updateItem = (id: string, patch: Partial<RepeatZoneItem>) => {
          setNode(node, {
            repeatItems: items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
          });
        };
        const removeItem = (id: string) => {
          setNode(node, { repeatItems: items.filter((it) => it.id !== id) });
        };
        return (
          <div className="space-y-2">
            <AnimatableSlider
              id={`${anim}.iterations`}
              label="Iterations"
              value={iters}
              min={0}
              max={32}
              step={1}
              onChangeLive={(v) => setNode(node, { iterations: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-9"
            />
            <div className="space-y-1">
              <label className="flex items-center gap-1.5 text-[9px] text-slate-300">
                <input
                  type="checkbox"
                  checked={hasInspect}
                  onChange={(e) =>
                    setNode(node, {
                      inspectionIndex: e.target.checked ? Math.max(0, iters - 1) : -1,
                    })
                  }
                  className="rounded border-white/20 bg-[#141922]"
                />
                Inspection Index (Debug)
              </label>
              {hasInspect && (
                <AnimatableSlider
                  id={`${anim}.inspectionIndex`}
                  label="Step"
                  value={Math.min(Math.max(0, iters - 1), node.inspectionIndex ?? 0)}
                  min={0}
                  max={Math.max(0, iters - 1)}
                  step={1}
                  onChangeLive={(v) => setNode(node, { inspectionIndex: Math.round(v) })}
                  formatValue={(v) => `#${Math.round(v)}`}
                  labelWidthClass="w-10"
                  valueWidthClass="w-9"
                />
              )}
            </div>
            <div className="pt-1 border-t border-white/10 space-y-1">
              <div className="text-[9px] uppercase tracking-wider text-rose-200/80 font-semibold">
                State Items ({items.length})
              </div>
              {items.map((item) => (
                <div key={item.id} className="flex items-center gap-1">
                  <input
                    value={item.name}
                    onChange={(e) => updateItem(item.id, { name: e.target.value })}
                    className="min-w-0 flex-1 min-h-[26px] rounded bg-[#111720] border border-white/10 px-1.5 text-[9px] text-slate-100"
                    aria-label="Repeat item name"
                  />
                  <select
                    value={item.kind}
                    onChange={(e) =>
                      updateItem(item.id, { kind: e.target.value as GeometrySocketKind })
                    }
                    className="min-h-[26px] rounded bg-[#111720] border border-white/10 px-1 text-[9px] text-slate-200"
                    aria-label="Repeat item type"
                  >
                    {REPEAT_SOCKET_KINDS.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={items.length <= 1}
                    onClick={() => removeItem(item.id)}
                    aria-label={`Hapus item ${item.name}`}
                    className="w-6 h-[26px] rounded bg-[#111720] hover:bg-red-500/20 text-slate-400 hover:text-red-300 disabled:opacity-25 flex items-center justify-center shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={addItem}
                className="w-full min-h-[26px] rounded-md border border-dashed border-rose-400/45 bg-rose-500/10 hover:bg-rose-500/20 text-rose-100 text-[9px] font-semibold"
              >
                + Tambah State Item
              </button>
            </div>
          </div>
        );
      }

      case 'repeatZoneInput':
        return (
          <div className="text-[9px] leading-snug text-rose-200/80">
            Iteration dimulai dari 0 hingga N−1. Socket state mengikuti Repeat Zone induk.
          </div>
        );

      case 'repeatZoneOutput':
        return (
          <div className="text-[9px] leading-snug text-rose-200/80">
            Hasil tiap iterasi dikirim kembali ke Repeat Input hingga selesai.
          </div>
        );

      case 'wave1D':
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={node.waveAxis ?? 'random'}
                onChange={(e) =>
                  setNode(node, { waveAxis: e.target.value as GeometryNode['waveAxis'] })
                }
                className="w-full min-h-[28px] rounded-md bg-[#111720] border border-white/10 px-1.5 text-[10px] text-slate-100"
                aria-label="Wave Axis"
              >
                <option value="random">Axis: Random</option>
                <option value="x">Axis: X</option>
                <option value="y">Axis: Y</option>
                <option value="z">Axis: Z</option>
              </select>
              <select
                value={node.waveEnvelope ?? 'endsPinned'}
                onChange={(e) =>
                  setNode(node, { waveEnvelope: e.target.value as GeometryNode['waveEnvelope'] })
                }
                className="w-full min-h-[28px] rounded-md bg-[#111720] border border-white/10 px-1.5 text-[10px] text-slate-100"
                aria-label="Wave Envelope"
              >
                <option value="endsPinned">Ends Pinned</option>
                <option value="rootPinned">Root Pinned</option>
                <option value="none">No Envelope</option>
              </select>
            </div>
            <AnimatableSlider
              id={`${anim}.count`}
              label="Samples"
              value={readNodeField(node, 'count', 6)}
              min={2}
              max={24}
              step={1}
              onChangeLive={(v) => setNode(node, { count: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.waveAmplitude`}
              label="Amplitude"
              value={readNodeField(node, 'waveAmplitude', 0.09)}
              min={0}
              max={1}
              step={0.01}
              onChangeLive={(v) => setNode(node, { waveAmplitude: v })}
              formatValue={(v) => v.toFixed(2)}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.waveFrequency`}
              label="Frequency"
              value={readNodeField(node, 'waveFrequency', 1.5)}
              min={0.1}
              max={8}
              step={0.1}
              onChangeLive={(v) => setNode(node, { waveFrequency: v })}
              formatValue={(v) => v.toFixed(1)}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.wavePhase`}
              label="Phase"
              value={readNodeField(node, 'wavePhase', 0)}
              min={-6.28}
              max={6.28}
              step={0.1}
              onChangeLive={(v) => setNode(node, { wavePhase: v })}
              formatValue={(v) => v.toFixed(2)}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.waveOctaves`}
              label="Octaves"
              value={readNodeField(node, 'waveOctaves', 2)}
              min={1}
              max={4}
              step={1}
              onChangeLive={(v) => setNode(node, { waveOctaves: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <AnimatableSlider
              id={`${anim}.seed`}
              label="Seed"
              value={readNodeField(node, 'seed', 1042)}
              min={1}
              max={99999}
              step={1}
              onChangeLive={(v) => setNode(node, { seed: Math.max(1, Math.round(v)) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'getPointAtIndex':
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {(['wrap', 'clamp'] as const).map((mode) => {
                const active = (node.indexWrapMode ?? 'wrap') === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setNode(node, { indexWrapMode: mode })}
                    className={`min-h-[28px] rounded-md text-[10px] font-medium border ${
                      active
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-100'
                        : 'bg-[#111720] border-white/10 text-slate-300'
                    }`}
                  >
                    {mode === 'wrap' ? 'Wrap' : 'Clamp'}
                  </button>
                );
              })}
            </div>
            <AnimatableSlider
              id={`${anim}.pointIndex`}
              label="Index"
              value={readNodeField(node, 'pointIndex', 0)}
              min={0}
              max={64}
              step={1}
              onChangeLive={(v) => setNode(node, { pointIndex: Math.max(0, Math.round(v)) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'surfaceEndPoint': {
        const dir = node.direction ?? [0, -1, 0];
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.height`}
              label="Length"
              value={readNodeField(node, 'height', 0.95)}
              min={0.05}
              max={5}
              step={0.05}
              onChangeLive={(v) => setNode(node, { height: v })}
              formatValue={(v) => `${v.toFixed(2)}m`}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.surfaceOffset`}
              label="Offset"
              value={readNodeField(node, 'surfaceOffset', 0.02)}
              min={0}
              max={0.5}
              step={0.005}
              onChangeLive={(v) => setNode(node, { surfaceOffset: v })}
              formatValue={(v) => v.toFixed(3)}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.segments`}
              label="Steps"
              value={readNodeField(node, 'segments', 8)}
              min={2}
              max={24}
              step={1}
              onChangeLive={(v) => setNode(node, { segments: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.jitter`}
              label="Jitter"
              value={readNodeField(node, 'jitter', 0.15)}
              min={0}
              max={1}
              step={0.02}
              onChangeLive={(v) => setNode(node, { jitter: v })}
              formatValue={(v) => v.toFixed(2)}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <div className="grid grid-cols-[24px_1fr_1fr_1fr] items-center gap-1">
              <span className="text-[9px] text-slate-400 font-semibold">Dir</span>
              {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                <input
                  key={axis}
                  type="number"
                  step="0.1"
                  value={dir[idx]}
                  onChange={(e) => {
                    const next: [number, number, number] = [...dir];
                    const parsed = parseFloat(e.target.value);
                    next[idx] = Number.isFinite(parsed) ? parsed : 0;
                    setNode(node, { direction: next });
                  }}
                  className="w-full min-h-[28px] rounded bg-[#111720] border border-white/10 px-1 text-[9px] text-slate-100 text-center"
                  aria-label={`Direction ${axis}`}
                />
              ))}
            </div>
            <AnimatableSlider
              id={`${anim}.seed`}
              label="Seed"
              value={readNodeField(node, 'seed', 1042)}
              min={1}
              max={99999}
              step={1}
              onChangeLive={(v) => setNode(node, { seed: Math.max(1, Math.round(v)) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
          </div>
        );
      }

      case 'vectorArray': {
        const mode = node.vectorArrayMode ?? 'append';
        const hint =
          mode === 'append'
            ? 'Gabungkan Start + Wave sebagai satu array berurutan.'
            : mode === 'bridgeEnd'
              ? 'Bentangkan wave dari Start ke End mengikuti lengkung permukaan.'
              : 'Tambahkan offset B secara relatif terhadap posisi A.';
        return (
          <div className="space-y-1.5">
            <select
              value={mode}
              onChange={(e) =>
                setNode(node, {
                  vectorArrayMode: e.target.value as GeometryNode['vectorArrayMode'],
                })
              }
              className="w-full min-h-[30px] rounded-md bg-[#111720] border border-white/10 px-2 text-[10px] text-slate-100"
            >
              <option value="append">Append (Start + Wave)</option>
              <option value="bridgeEnd">Bridge to End Point</option>
              <option value="addRelative">Add Relative Offset</option>
            </select>
            <div className="text-[9px] leading-snug text-slate-400">{hint}</div>
          </div>
        );
      }

      case 'curveFromVectors':
        return (
          <div className="space-y-1.5">
            <select
              value={node.editorCurveType ?? 'bezier'}
              onChange={(e) =>
                setNode(node, {
                  editorCurveType: e.target.value as GeometryNode['editorCurveType'],
                })
              }
              className="w-full min-h-[30px] rounded-md bg-[#111720] border border-white/10 px-2 text-[10px] text-slate-100"
            >
              <option value="bezier">Bezier (Editor API)</option>
              <option value="catmull">Catmull-Rom</option>
              <option value="poly">Polyline</option>
            </select>
            <AnimatableSlider
              id={`${anim}.curveResolution`}
              label="Resolution"
              value={readNodeField(node, 'curveResolution', 10)}
              min={2}
              max={24}
              step={1}
              onChangeLive={(v) => setNode(node, { curveResolution: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-10"
            />
            <label className="flex items-center gap-2 min-h-[28px] px-1 text-[10px] text-slate-200 select-none">
              <input
                type="checkbox"
                checked={Boolean(node.curveCyclic)}
                onChange={(e) => setNode(node, { curveCyclic: e.target.checked })}
                className="w-3.5 h-3.5 accent-cyan-400"
              />
              Cyclic (Closed Curve)
            </label>
            <div className="text-[9px] leading-snug text-cyan-200/75">
              Menggunakan API Curve editor tanpa geo setup otomatis.
            </div>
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

      case 'resolveCurveOverlap': {
        const mode = node.overlapMode ?? 'push';
        const hint =
          mode === 'push'
            ? 'Geser titik secara lateral di bidang normal agar tidak saling silang/tumpuk.'
            : mode === 'reject'
              ? 'Tolak kurva yang tumpang tindih dari sudut pandang face normal.'
              : 'Hanya deteksi & keluarkan Has Overlap / Overlap Count.';
        return (
          <div className="space-y-1.5">
            <select
              value={mode}
              onChange={(e) =>
                setNode(node, {
                  overlapMode: e.target.value as GeometryNode['overlapMode'],
                })
              }
              className="w-full min-h-[30px] rounded-md bg-[#111720] border border-teal-400/30 px-2 text-[10px] text-slate-100"
              aria-label="Overlap Mode"
            >
              <option value="push">Push (Geser di Bidang Normal)</option>
              <option value="reject">Reject (Buang Jika Tumpuk)</option>
              <option value="markOnly">Detect Only (Bool/Count)</option>
            </select>
            <AnimatableSlider
              id={`${anim}.minDistance`}
              label="Clearance"
              value={readNodeField(node, 'minDistance', 0.095)}
              min={0.01}
              max={0.6}
              step={0.005}
              onChangeLive={(v) => setNode(node, { minDistance: v })}
              formatValue={(v) => v.toFixed(3)}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            {mode === 'push' && (
              <>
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
                  valueWidthClass="w-11"
                />
                <AnimatableSlider
                  id={`${anim}.iterations`}
                  label="Passes"
                  value={readNodeField(node, 'iterations', 10)}
                  min={1}
                  max={24}
                  step={1}
                  onChangeLive={(v) => setNode(node, { iterations: Math.round(v) })}
                  formatValue={(v) => `${Math.round(v)}`}
                  labelWidthClass="w-16"
                  valueWidthClass="w-11"
                />
              </>
            )}
            <AnimatableSlider
              id={`${anim}.overlapNormalDot`}
              label="Same Side"
              value={readNodeField(node, 'overlapNormalDot', 0.15)}
              min={-1}
              max={0.95}
              step={0.05}
              onChangeLive={(v) => setNode(node, { overlapNormalDot: v })}
              formatValue={(v) => v.toFixed(2)}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <label className="flex items-center gap-1.5 min-h-[28px] px-1 text-[10px] text-slate-200 select-none">
                <input
                  type="checkbox"
                  checked={node.overlapPinStart !== false}
                  onChange={(e) => setNode(node, { overlapPinStart: e.target.checked })}
                  className="w-3.5 h-3.5 accent-teal-400"
                />
                Pin Start
              </label>
              <label className="flex items-center gap-1.5 min-h-[28px] px-1 text-[10px] text-slate-200 select-none">
                <input
                  type="checkbox"
                  checked={Boolean(node.overlapPinEnd)}
                  onChange={(e) => setNode(node, { overlapPinEnd: e.target.checked })}
                  className="w-3.5 h-3.5 accent-teal-400"
                />
                Pin End
              </label>
            </div>
            <div className="text-[9px] leading-snug text-teal-200/80">{hint}</div>
          </div>
        );
      }

      case 'duplicateFaces':
        return (
          <div className="space-y-1.5">
            <AnimatableSlider
              id={`${anim}.value`}
              label="Scale Gap"
              value={readNodeField(node, 'value', 1.04)}
              min={0.5}
              max={1.5}
              step={0.01}
              onChangeLive={(v) => setNode(node, { value: v })}
              formatValue={(v) => `${v.toFixed(2)}×`}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.normalOffset`}
              label="Normal Gap"
              value={readNodeField(node, 'normalOffset', 0.025)}
              min={-0.2}
              max={0.3}
              step={0.005}
              onChangeLive={(v) => setNode(node, { normalOffset: v })}
              formatValue={(v) => v.toFixed(3)}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <div className="text-[9px] leading-snug text-slate-400">
              Duplikasi face &amp; vertex dengan celah terhadap mesh sumber.
            </div>
          </div>
        );

      case 'getCurveAtIndex':
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {(['wrap', 'clamp'] as const).map((mode) => {
                const active = (node.indexWrapMode ?? 'wrap') === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setNode(node, { indexWrapMode: mode })}
                    className={`min-h-[28px] rounded-md text-[10px] font-medium border ${
                      active
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-100'
                        : 'bg-[#111720] border-white/10 text-slate-300'
                    }`}
                  >
                    {mode === 'wrap' ? 'Wrap' : 'Clamp'}
                  </button>
                );
              })}
            </div>
            <AnimatableSlider
              id={`${anim}.pointIndex`}
              label="Index"
              value={readNodeField(node, 'pointIndex', 0)}
              min={0}
              max={64}
              step={1}
              onChangeLive={(v) => setNode(node, { pointIndex: Math.max(0, Math.round(v)) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-14"
              valueWidthClass="w-10"
            />
          </div>
        );

      case 'findNearestVertex': {
        const pos = node.vectorA ?? [0, 0, 0];
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-[26px_1fr_1fr_1fr] items-center gap-1">
              <span className="text-[9px] text-slate-400 font-semibold">Pos</span>
              {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                <input
                  key={axis}
                  type="number"
                  step="0.05"
                  value={pos[idx]}
                  onChange={(e) => {
                    const next: [number, number, number] = [...pos];
                    const parsed = parseFloat(e.target.value);
                    next[idx] = Number.isFinite(parsed) ? parsed : 0;
                    setNode(node, { vectorA: next });
                  }}
                  className="w-full min-h-[28px] rounded bg-[#111720] border border-white/10 px-1 text-[9px] text-slate-100 text-center"
                  aria-label={`Target ${axis}`}
                />
              ))}
            </div>
            <div className="text-[9px] leading-snug text-slate-400">
              Cari vertex terdekat. Hubungkan Exclude untuk melewati vertex yang sudah dipakai.
            </div>
          </div>
        );
      }

      case 'slideVertex': {
        const constraint = node.slideConstraint ?? 'surface';
        return (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1">
              {(['surface', 'free'] as const).map((mode) => {
                const active = constraint === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setNode(node, { slideConstraint: mode })}
                    className={`min-h-[28px] rounded-md text-[10px] font-medium border ${
                      active
                        ? 'bg-teal-500/20 border-teal-400/50 text-teal-100'
                        : 'bg-[#111720] border-white/10 text-slate-300'
                    }`}
                  >
                    {mode === 'surface' ? 'Surface Slide' : 'Free 3D'}
                  </button>
                );
              })}
            </div>
            <AnimatableSlider
              id={`${anim}.slideFactor`}
              label="Factor"
              value={readNodeField(node, 'slideFactor', 1.0)}
              min={0}
              max={1}
              step={0.02}
              onChangeLive={(v) => setNode(node, { slideFactor: v })}
              formatValue={(v) => v.toFixed(2)}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.minDistance`}
              label="Min Gap"
              value={readNodeField(node, 'minDistance', 0.025)}
              min={0.002}
              max={0.25}
              step={0.002}
              onChangeLive={(v) => setNode(node, { minDistance: v })}
              formatValue={(v) => v.toFixed(3)}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.iterations`}
              label="Push Rings"
              value={readNodeField(node, 'iterations', 6)}
              min={1}
              max={12}
              step={1}
              onChangeLive={(v) => setNode(node, { iterations: Math.round(v) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.surfaceOffset`}
              label="Surf Off"
              value={readNodeField(node, 'surfaceOffset', 0.02)}
              min={0}
              max={0.2}
              step={0.005}
              onChangeLive={(v) => setNode(node, { surfaceOffset: v })}
              formatValue={(v) => v.toFixed(3)}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <AnimatableSlider
              id={`${anim}.pointIndex`}
              label="Vert Idx"
              value={readNodeField(node, 'pointIndex', 0)}
              min={0}
              max={500}
              step={1}
              onChangeLive={(v) => setNode(node, { pointIndex: Math.max(0, Math.round(v)) })}
              formatValue={(v) => `${Math.round(v)}`}
              labelWidthClass="w-16"
              valueWidthClass="w-11"
            />
            <div className="text-[9px] leading-snug text-teal-200/80">
              Geser vertex mendekati target &amp; dorong vertex tetangga agar tidak saling melewati.
            </div>
          </div>
        );
      }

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
      isOutputNode={(node) =>
        node.type === 'groupOutput' || node.type === 'repeatZoneOutput'
      }
      isProtectedNode={(node) => node.type === 'repeatZoneInput'}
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
      getInputs={(node) =>
        getGeometryNodeInputs(node, findParentRepeatZone(nodes, node.id))
      }
      getOutputs={(node) =>
        getGeometryNodeOutputs(node, findParentRepeatZone(nodes, node.id))
      }
      getParentedBadge={(node, childCount) =>
        node.type === 'repeatZone'
          ? {
              label: `Repeat Zone · ${Math.round(node.iterations ?? 3)} iter · ${childCount} nodes`,
              actionLabel: 'Buka Isi',
              accent: 'rose',
            }
          : null
      }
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
              onClick={applyAnimeHairV2Preset}
              className="min-h-[34px] rounded-md bg-teal-500/15 hover:bg-teal-500/25 border border-teal-400/35 text-teal-100 text-[10px] font-semibold flex items-center gap-1.5 px-2 disabled:opacity-40"
            >
              <span className="w-2 h-2 rounded-full bg-teal-300 shrink-0" />
              <span className="truncate flex-1 text-left">Anime Hair v2</span>
            </button>
            <button
              type="button"
              disabled={!object}
              onClick={applyRepeatDemoPreset}
              className="min-h-[34px] rounded-md bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-100 text-[10px] font-semibold flex items-center gap-1.5 px-2 disabled:opacity-40"
            >
              <span className="w-2 h-2 rounded-full bg-rose-300 shrink-0" />
              <span className="truncate flex-1 text-left">Repeat Demo</span>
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
              onClick={applyAnimeHairV2Preset}
              className="min-h-[38px] px-4 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
            >
              Anime Hair v2 (Shell)
            </button>
            <button
              type="button"
              onClick={applyRepeatDemoPreset}
              className="min-h-[38px] px-4 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold flex items-center gap-1.5"
            >
              Repeat + Switch Demo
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
