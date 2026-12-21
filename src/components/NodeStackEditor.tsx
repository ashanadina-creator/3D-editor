import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowDownUp,
  ArrowUp,
  ArrowUpToLine,
  Box,
  Cable,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Plus,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import { SceneObject } from '../engine/types';

export interface SharedNodeBase {
  id: string;
  type: string;
  name: string;
  stackId?: string;
  linkGroupId?: string;
  linkGroupColor?: string;
}

export interface SharedNodeLink {
  id: string;
  fromNodeId: string;
  fromSocket: string;
  toNodeId: string;
  toSocket: string;
}

export interface SharedNodeSocket {
  id: string;
  label: string;
  kind: string;
}

export interface SharedNodeCategory {
  title: string;
  items: { type: string; label: string; description: string }[];
}

export type NodeInsertPlacement = 'above' | 'below' | 'join' | 'top' | 'bottom';

export function applyLinkedNodePatch<TNode extends SharedNodeBase>(
  nodes: TNode[],
  target: TNode,
  patch: Partial<TNode>
): TNode[] {
  const linkedIds = target.linkGroupId
    ? new Set(
        nodes
          .filter((item) => item.linkGroupId === target.linkGroupId)
          .map((item) => item.id)
      )
    : new Set([target.id]);
  return nodes.map((item) =>
    linkedIds.has(item.id) ? { ...item, ...patch, id: item.id } : item
  );
}

function createUniqueLinkColor<TNode extends SharedNodeBase>(nodes: TNode[]): string {
  const used = new Set(nodes.map((item) => item.linkGroupColor).filter(Boolean));
  for (let attempt = 0; attempt < 360; attempt += 1) {
    const hue = Math.floor(Math.random() * 360);
    const saturation = 62 + Math.floor(Math.random() * 16);
    const lightness = 38 + Math.floor(Math.random() * 10);
    const chroma = ((1 - Math.abs((2 * lightness) / 100 - 1)) * saturation) / 100;
    const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = lightness / 100 - chroma / 2;
    const [r, g, b] =
      hue < 60
        ? [chroma, x, 0]
        : hue < 120
        ? [x, chroma, 0]
        : hue < 180
        ? [0, chroma, x]
        : hue < 240
        ? [0, x, chroma]
        : hue < 300
        ? [x, 0, chroma]
        : [chroma, 0, x];
    const hex =
      '#' +
      [r, g, b]
        .map((v) =>
          Math.round((v + m) * 255)
            .toString(16)
            .padStart(2, '0')
        )
        .join('');
    if (!used.has(hex)) return hex;
  }
  let fallbackColor = '#7c3aed';
  while (used.has(fallbackColor)) {
    fallbackColor =
      '#' +
      Math.floor(Math.random() * 0xffffff)
        .toString(16)
        .padStart(6, '0');
  }
  return fallbackColor;
}

export interface NodeStackEditorProps<
  TNode extends SharedNodeBase,
  TLink extends SharedNodeLink,
> {
  // Header
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  iconContainerClassName?: string;
  headerActions?: React.ReactNode;
  headerExtra?: React.ReactNode;
  closeAriaLabel: string;
  objectSelectAriaLabel: string;
  objects: SceneObject[];
  activeObject: SceneObject | undefined;
  renderObjectOptionLabel?: (obj: SceneObject) => string;
  onSelectObject: (id: string) => void;
  onClose: () => void;

  // Graph data & lifecycle
  nodes: TNode[];
  links: TLink[];
  onCommitGraph: (nodes: TNode[], links: TLink[], toastMessage?: string) => void;
  createNode: (type: string) => TNode | null;
  isOutputNode: (node: TNode) => boolean;
  singletonOutputType?: string;
  stackIdPrefix: string;
  linkGroupIdPrefix: string;
  cloneNodeId: (node: TNode) => string;
  makeLink: (
    fromNodeId: string,
    fromSocket: string,
    toNodeId: string,
    toSocket: string
  ) => TLink;
  allowRename?: boolean;
  onRenameNode?: (node: TNode, nextName: string) => void;

  // Schema & visual mapping
  categories: SharedNodeCategory[];
  getNodeBorderClass: (node: TNode) => string;
  getInputs: (node: TNode) => SharedNodeSocket[];
  getOutputs: (node: TNode) => SharedNodeSocket[];
  getSocketDotClass: (kind: string) => string;
  isSocketCompatible?: (fromKind: string, toKind: string) => boolean;

  // Slots
  sidebarExtra?: React.ReactNode;
  mainHeaderExtra?: React.ReactNode;
  mainTopBanner?: React.ReactNode;
  emptyState?: React.ReactNode;
  emptySelectionMessage?: string;
  renderInputDefault?: (
    node: TNode,
    socket: SharedNodeSocket,
    hasLink: boolean
  ) => React.ReactNode;
  renderNodeControls?: (
    node: TNode,
    helpers: {
      getLink: (socketId: string) => TLink | undefined;
    }
  ) => React.ReactNode;
  renderOutputsExtra?: (node: TNode) => React.ReactNode;
  footerContent?: React.ReactNode;
}

export function NodeStackEditor<
  TNode extends SharedNodeBase,
  TLink extends SharedNodeLink,
>({
  title,
  subtitle,
  icon,
  iconContainerClassName = 'bg-amber-500/15 text-amber-300',
  headerActions,
  headerExtra,
  closeAriaLabel,
  objectSelectAriaLabel,
  objects,
  activeObject,
  renderObjectOptionLabel,
  onSelectObject,
  onClose,
  nodes,
  links,
  onCommitGraph,
  createNode,
  isOutputNode,
  singletonOutputType,
  stackIdPrefix,
  linkGroupIdPrefix,
  cloneNodeId,
  makeLink,
  allowRename = false,
  onRenameNode,
  categories,
  getNodeBorderClass,
  getInputs,
  getOutputs,
  getSocketDotClass,
  isSocketCompatible,
  sidebarExtra,
  mainHeaderExtra,
  mainTopBanner,
  emptyState,
  emptySelectionMessage = 'Pilih objek untuk mulai mengedit node.',
  renderInputDefault,
  renderNodeControls,
  renderOutputsExtra,
  footerContent,
}: NodeStackEditorProps<TNode, TLink>) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [insertPlacement, setInsertPlacement] =
    useState<NodeInsertPlacement>('below');
  const [collapsedNodes, setCollapsedNodes] = useState<string[]>(() => {
    const initialCollapsed: string[] = [];
    const stackIds = Array.from(
      new Set(
        nodes
          .map((node) => node.stackId)
          .filter((id): id is string => Boolean(id))
      )
    );
    stackIds.forEach((stackId) => {
      const members = nodes.filter((node) => node.stackId === stackId);
      // Keep the last/topmost stack node expanded and collapse the rest on first open.
      members.slice(0, -1).forEach((node) => initialCollapsed.push(node.id));
    });
    return initialCollapsed;
  });
  const [openSourceKey, setOpenSourceKey] = useState<string | null>(null);
  const [addNodePanelOpen, setAddNodePanelOpen] = useState(false);
  const [activeAddCategory, setActiveAddCategory] = useState<string>(
    categories[0]?.title ?? ''
  );

  // Reset open dropdown when switching active object
  useEffect(() => {
    setOpenSourceKey(null);
  }, [activeObject?.id]);

  const outputIndex = nodes.findIndex((node) => isOutputNode(node));
  const maxInsertIndex = outputIndex < 0 ? nodes.length : outputIndex;

  const getInsertionIndex = () => {
    const selectedIndex = nodes.findIndex((item) => item.id === selectedNodeId);
    if (insertPlacement === 'top') return 0;
    if (insertPlacement === 'bottom' || selectedIndex < 0)
      return maxInsertIndex;
    if (insertPlacement === 'above')
      return Math.min(selectedIndex, maxInsertIndex);
    return Math.min(selectedIndex + 1, maxInsertIndex);
  };

  const addNode = (type: string) => {
    if (!activeObject) return;
    if (
      singletonOutputType &&
      type === singletonOutputType &&
      nodes.some((node) => node.type === singletonOutputType)
    ) {
      return;
    }
    const created = createNode(type);
    if (!created) return;

    const targetIndex = getInsertionIndex();
    const selectedForJoin =
      insertPlacement === 'join'
        ? nodes.find(
            (item) => item.id === selectedNodeId && !isOutputNode(item)
          )
        : undefined;
    const joinStackId = selectedForJoin
      ? selectedForJoin.stackId ?? `${stackIdPrefix}${Date.now()}`
      : undefined;
    if (joinStackId) created.stackId = joinStackId;

    const preparedNodes = joinStackId
      ? nodes.map((item) =>
          item.id === selectedForJoin?.id
            ? { ...item, stackId: joinStackId }
            : item
        )
      : nodes;

    const nextNodes = isOutputNode(created)
      ? [...preparedNodes.filter((item) => !isOutputNode(item)), created]
      : (() => {
          const next = [...preparedNodes];
          next.splice(targetIndex, 0, created);
          return next;
        })();

    onCommitGraph(
      nextNodes,
      links,
      `Node "${created.name}" ditambahkan`
    );
    if (!isOutputNode(created)) setSelectedNodeId(created.id);
  };

  const connect = (target: TNode, socketId: string, value: string) => {
    const [sourceId, sourceSocket] = value ? value.split('::') : ['', ''];
    const linkedIds = target.linkGroupId
      ? nodes
          .filter((item) => item.linkGroupId === target.linkGroupId)
          .map((item) => item.id)
      : [target.id];
    const next = links.filter(
      (link) =>
        !(linkedIds.includes(link.toNodeId) && link.toSocket === socketId)
    );
    if (sourceId && sourceSocket) {
      linkedIds.forEach((targetId) =>
        next.push(makeLink(sourceId, sourceSocket, targetId, socketId))
      );
    }
    onCommitGraph(nodes, next);
  };

  const duplicateNode = (node: TNode, linked: boolean) => {
    if (isOutputNode(node)) return;
    const id = cloneNodeId(node);
    const existingGroup = node.linkGroupId;
    const linkGroupId = linked
      ? existingGroup ?? `${linkGroupIdPrefix}${Date.now()}`
      : undefined;
    const linkGroupColor = linked
      ? nodes.find(
          (item) => item.linkGroupId === existingGroup && item.linkGroupColor
        )?.linkGroupColor ?? createUniqueLinkColor(nodes)
      : undefined;
    const nextNodes = nodes.map((item) =>
      linked &&
      (item.id === node.id ||
        (existingGroup && item.linkGroupId === existingGroup))
        ? { ...item, linkGroupId, linkGroupColor }
        : item
    );
    const clone: TNode = {
      ...node,
      id,
      name: node.name + (linked ? ' (Linked)' : ' Copy'),
      linkGroupId,
      linkGroupColor,
    };
    const nodeIndex = nodes.findIndex((item) => item.id === node.id);
    const next = [...nextNodes];
    next.splice(Math.min(nodeIndex + 1, next.length), 0, clone);
    const clonedInputs = links
      .filter((link) => link.toNodeId === node.id)
      .map((link) => makeLink(link.fromNodeId, link.fromSocket, id, link.toSocket));
    onCommitGraph(next, [...links, ...clonedInputs]);
    setSelectedNodeId(id);
    if (linked) setCollapsedNodes((current) => [...current, id]);
  };

  const moveNode = (node: TNode, direction: -1 | 1) => {
    if (isOutputNode(node)) return;
    const index = nodes.findIndex((item) => item.id === node.id);
    if (index < 0) return;
    const stackId = node.stackId;
    const moving = stackId
      ? nodes.filter((item) => item.stackId === stackId)
      : [node];
    const movingIndices = moving.map((item) =>
      nodes.findIndex((entry) => entry.id === item.id)
    );
    const start = Math.min(...movingIndices);
    const end = Math.max(...movingIndices);
    const targetIndex = direction < 0 ? start - 1 : end + 1;
    if (targetIndex < 0 || targetIndex >= nodes.length) return;
    const neighbor = nodes[targetIndex];
    if (isOutputNode(neighbor)) return;
    const neighborStack = neighbor.stackId
      ? nodes.filter((item) => item.stackId === neighbor.stackId)
      : [neighbor];
    const next = nodes.filter(
      (item) => !moving.some((entry) => entry.id === item.id)
    );
    const neighborFirstIndex = nodes.findIndex(
      (item) => item.id === neighborStack[0].id
    );
    const insertion = nodes
      .slice(0, neighborFirstIndex)
      .filter((item) => !moving.some((entry) => entry.id === item.id)).length;
    next.splice(
      direction < 0 ? insertion : insertion + neighborStack.length,
      0,
      ...moving
    );
    onCommitGraph(next, links);
  };

  const joinNode = (node: TNode, direction: -1 | 1) => {
    const index = nodes.findIndex((item) => item.id === node.id);
    const neighbor = nodes[index + direction];
    if (!neighbor || isOutputNode(node) || isOutputNode(neighbor)) return;
    const stackId =
      node.stackId ?? neighbor.stackId ?? `${stackIdPrefix}${Date.now()}`;
    const mergeIds = new Set(
      [node.stackId, neighbor.stackId, stackId].filter(Boolean)
    );
    const next = nodes.map((item) =>
      mergeIds.has(item.stackId) ||
      item.id === node.id ||
      item.id === neighbor.id
        ? { ...item, stackId }
        : item
    );
    onCommitGraph(next, links);
    const mergedNodeIds = next
      .filter((item) => item.stackId === stackId)
      .map((item) => item.id);
    setCollapsedNodes((current) =>
      Array.from(new Set([...current, ...mergedNodeIds]))
    );
  };

  const ungroupNode = (node: TNode) => {
    if (!node.stackId) return;
    onCommitGraph(
      nodes.map((item) =>
        item.stackId === node.stackId ? { ...item, stackId: undefined } : item
      ),
      links
    );
  };

  const removeNode = (node: TNode) => {
    if (isOutputNode(node)) return;
    const remaining = nodes.filter((item) => item.id !== node.id);
    const remainingGroup = node.linkGroupId
      ? remaining.filter((item) => item.linkGroupId === node.linkGroupId)
      : [];
    const normalized =
      remainingGroup.length < 2 && node.linkGroupId
        ? remaining.map((item) =>
            item.linkGroupId === node.linkGroupId
              ? { ...item, linkGroupId: undefined, linkGroupColor: undefined }
              : item
          )
        : remaining;
    onCommitGraph(
      normalized,
      links.filter(
        (link) => link.fromNodeId !== node.id && link.toNodeId !== node.id
      )
    );
    setCollapsedNodes((current) => current.filter((id) => id !== node.id));
  };

  const sourceGroupsFor = (targetIndex: number, targetKind: string) => {
    const eligible = nodes
      .slice(0, targetIndex)
      .filter((node) => !isOutputNode(node));
    const consumed = new Set<string>();
    return eligible
      .slice()
      .reverse()
      .flatMap((node) => {
        if (consumed.has(node.id)) return [];
        const members = node.stackId
          ? eligible.filter((item) => item.stackId === node.stackId)
          : [node];
        members.forEach((item) => consumed.add(item.id));
        const nearestIndex = Math.max(
          ...members.map((item) =>
            nodes.findIndex((entry) => entry.id === item.id)
          )
        );
        const distance = targetIndex - nearestIndex;
        return [
          {
            distance,
            title: String(distance),
            stacked: members.length > 1,
            nodes: members
              .slice()
              .reverse()
              .map((member) => ({
                id: member.id,
                name: member.name,
                options: getOutputs(member)
                  .filter((socket) =>
                    isSocketCompatible
                      ? isSocketCompatible(socket.kind, targetKind)
                      : true
                  )
                  .map((socket) => ({
                    value: `${member.id}::${socket.id}`,
                    label: socket.label,
                  })),
              })),
          },
        ];
      })
      .sort((a, b) => a.distance - b.distance);
  };

  const getLink = (node: TNode, socketId: string) =>
    links.find((link) => link.toNodeId === node.id && link.toSocket === socketId);

  const placementSelectId = `node-insertion-placement-${title
    .toLowerCase()
    .replace(/\s+/g, '-')}`;

  return (
    <div className="fixed inset-0 z-[120] bg-[#11151c] text-slate-100 flex flex-col">
      <header className="shrink-0 border-b border-white/10 bg-[#181d26] px-3 py-3 sm:px-5 flex items-center gap-2.5 sm:gap-3">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconContainerClassName}`}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold truncate">{title}</div>
          <div className="text-[10px] text-slate-400 truncate">{subtitle}</div>
        </div>
        {headerActions}
        <select
          aria-label={objectSelectAriaLabel}
          value={activeObject?.id ?? ''}
          onChange={(e) => onSelectObject(e.target.value)}
          className="max-w-[38vw] min-h-[38px] bg-[#252c37] border border-white/10 rounded-lg px-2 text-xs"
        >
          {objects.map((item) => (
            <option key={item.id} value={item.id}>
              {renderObjectOptionLabel ? renderObjectOptionLabel(item) : item.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={onClose}
          aria-label={closeAriaLabel}
          className="w-10 h-10 rounded-xl bg-[#272e39] hover:bg-[#323a48] flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      {headerExtra}

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <aside className="shrink-0 lg:w-60 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#171c24] p-3 overflow-y-auto max-h-[32vh] lg:max-h-none">
          <div className="mb-3">
            <label
              htmlFor={placementSelectId}
              className="block text-[9px] uppercase tracking-wider text-slate-500 mb-1.5"
            >
              Add position
            </label>
            <select
              id={placementSelectId}
              aria-label="New node placement"
              value={insertPlacement}
              onChange={(e) =>
                setInsertPlacement(e.target.value as NodeInsertPlacement)
              }
              className="w-full min-h-[36px] bg-[#202833] border border-white/10 rounded-lg px-2 text-[11px] text-slate-200"
            >
              <option value="above">Di atas node terpilih</option>
              <option value="below">Di bawah node terpilih</option>
              <option value="join">Join node</option>
              <option value="top">Paling atas</option>
              <option value="bottom">Paling bawah</option>
            </select>
          </div>

          <section className="rounded-lg border border-white/10 bg-[#1d2530] overflow-hidden">
            <button
              type="button"
              aria-expanded={addNodePanelOpen}
              onClick={() => setAddNodePanelOpen((open) => !open)}
              className="w-full min-h-[42px] px-2.5 flex items-center gap-2 text-left hover:bg-white/5"
            >
              {addNodePanelOpen ? (
                <ChevronDown className="w-4 h-4 text-amber-300" />
              ) : (
                <ChevronRight className="w-4 h-4 text-amber-300" />
              )}
              <span className="text-[10px] font-bold tracking-[0.16em] text-slate-300 uppercase flex-1">
                Add Node
              </span>
              <span className="text-[9px] text-slate-500">
                {categories.reduce((count, group) => count + group.items.length, 0)}{' '}
                types
              </span>
            </button>
            {addNodePanelOpen && (
              <div className="p-2 border-t border-white/5">
                <div className="mb-2 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:thin]">
                  {categories.map((group) => (
                    <button
                      key={group.title}
                      type="button"
                      onClick={() =>
                        setActiveAddCategory((current) =>
                          current === group.title ? '' : group.title
                        )
                      }
                      aria-expanded={activeAddCategory === group.title}
                      className={`shrink-0 min-h-[32px] rounded-md px-3 text-[9px] font-bold uppercase tracking-wider border transition-colors ${
                        activeAddCategory === group.title
                          ? 'bg-amber-400/15 border-amber-400/30 text-amber-200'
                          : 'bg-[#222a35] border-white/5 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {group.title}
                    </button>
                  ))}
                </div>
                {categories
                  .filter((group) => group.title === activeAddCategory)
                  .map((group) => (
                    <section key={group.title} className="mb-2">
                      <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
                        {group.items.map((item) => (
                          <button
                            key={item.type}
                            type="button"
                            onClick={() => addNode(item.type)}
                            disabled={
                              !activeObject ||
                              (Boolean(singletonOutputType) &&
                                item.type === singletonOutputType &&
                                nodes.some((n) => n.type === singletonOutputType))
                            }
                            className="min-h-[43px] rounded-lg px-2.5 py-2 bg-[#222a35] hover:bg-[#2c3542] disabled:opacity-40 border border-white/5 text-left flex items-center gap-2"
                          >
                            <Plus className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                            <span className="min-w-0">
                              <span className="block text-[11px] font-semibold truncate">
                                {item.label}
                              </span>
                              <span className="block text-[9px] text-slate-500 truncate">
                                {item.description}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  ))}
              </div>
            )}
          </section>

          {sidebarExtra}
        </aside>

        <main className="flex-1 min-h-0 overflow-auto p-3 sm:p-5">
          {!activeObject ? (
            <div className="text-sm text-slate-400">{emptySelectionMessage}</div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div>
                  <div className="text-sm font-semibold">{activeObject.name}</div>
                  <div className="text-[10px] text-slate-500">
                    {nodes.length} nodes · {links.length} connections
                  </div>
                </div>
                {mainHeaderExtra ?? (
                  <div className="text-[10px] text-emerald-300 flex items-center gap-1">
                    <CircleDot className="w-3 h-3" /> Live preview
                  </div>
                )}
              </div>

              {mainTopBanner}

              {nodes.length === 0 && emptyState ? (
                emptyState
              ) : (
                <>
                  <div className="grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-3 items-start">
                    {nodes.map((node, nodeIndex) => {
                      const nodeInputs = getInputs(node);
                      const nodeOutputs = getOutputs(node);
                      const isOutput = isOutputNode(node);
                      const stackMembers = node.stackId
                        ? nodes.filter((item) => item.stackId === node.stackId)
                        : [];
                      const stackPosition = stackMembers.findIndex(
                        (item) => item.id === node.id
                      );
                      const isStacked = stackMembers.length > 1;
                      const isLinkedTwin = Boolean(
                        node.linkGroupId &&
                          nodes.some(
                            (item) =>
                              item.id !== node.id &&
                              item.linkGroupId === node.linkGroupId
                          )
                      );
                      const linkedTwinActive =
                        isLinkedTwin &&
                        nodes.some(
                          (item) =>
                            item.id === selectedNodeId &&
                            item.linkGroupId === node.linkGroupId
                        );
                      const stackStart = isStacked
                        ? Math.min(
                            ...stackMembers.map((item) =>
                              nodes.findIndex((entry) => entry.id === item.id)
                            )
                          )
                        : nodeIndex;
                      const stackEnd = isStacked
                        ? Math.max(
                            ...stackMembers.map((item) =>
                              nodes.findIndex((entry) => entry.id === item.id)
                            )
                          )
                        : nodeIndex;
                      const isCollapsed = collapsedNodes.includes(node.id);
                      const hasOpenDropdown = openSourceKey?.startsWith(
                        `${node.id}::`
                      );

                      return (
                        <article
                          key={node.id}
                          onClick={() => setSelectedNodeId(node.id)}
                          className={`relative rounded-xl border bg-[#1b222c] shadow-lg overflow-visible transition-all duration-300 ${getNodeBorderClass(
                            node
                          )} ${
                            selectedNodeId === node.id
                              ? 'ring-2 ring-amber-400/70'
                              : ''
                          } ${
                            linkedTwinActive
                              ? 'animate-pulse ring-2 ring-offset-2 ring-offset-[#11151c]'
                              : ''
                          } ${isStacked ? 'col-span-full' : ''}`}
                          style={{
                            zIndex: hasOpenDropdown
                              ? 250
                              : isStacked
                              ? isCollapsed
                                ? 20 + stackPosition
                                : 100 + stackPosition
                              : undefined,
                            ...(isStacked
                              ? {
                                  marginTop:
                                    stackPosition > 0 ? '-30px' : '0px',
                                  marginLeft: stackPosition * 6 + 'px',
                                  width: `calc(100% - ${stackPosition * 6}px)`,
                                }
                              : {}),
                            ...(isLinkedTwin && node.linkGroupColor
                              ? {
                                  backgroundColor: `color-mix(in srgb, ${node.linkGroupColor} 20%, #1b222c)`,
                                  borderColor: node.linkGroupColor,
                                  boxShadow: linkedTwinActive
                                    ? `0 0 0 2px ${node.linkGroupColor}, 0 0 22px ${node.linkGroupColor}88`
                                    : undefined,
                                }
                              : {}),
                          }}
                        >
                          <div
                            className={`px-2 py-2 flex items-center gap-1.5 rounded-t-xl ${
                              isCollapsed ? 'rounded-b-xl' : ''
                            } ${isStacked ? 'min-h-[42px]' : ''}`}
                            style={
                              isLinkedTwin && node.linkGroupColor
                                ? {
                                    backgroundColor: `color-mix(in srgb, ${node.linkGroupColor} 28%, #252e3a)`,
                                  }
                                : { backgroundColor: '#252e3a' }
                            }
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCollapsedNodes((current) => {
                                  const wasCollapsed = current.includes(node.id);
                                  if (!wasCollapsed) return [...current, node.id];
                                  if (!isStacked)
                                    return current.filter((id) => id !== node.id);
                                  const stackIds = new Set(
                                    stackMembers.map((item) => item.id)
                                  );
                                  return [
                                    ...current.filter((id) => !stackIds.has(id)),
                                    ...stackMembers
                                      .filter((item) => item.id !== node.id)
                                      .map((item) => item.id),
                                  ];
                                });
                              }}
                              aria-label={
                                (isCollapsed ? 'Expand ' : 'Collapse ') + node.name
                              }
                              aria-expanded={!isCollapsed}
                              className="w-7 h-7 rounded-md hover:bg-white/5 text-slate-300 flex items-center justify-center shrink-0"
                            >
                              {isCollapsed ? (
                                <ChevronRight className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>
                            <Box className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                            {allowRename && onRenameNode ? (
                              <input
                                value={node.name}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) =>
                                  onRenameNode(node, e.target.value)
                                }
                                className="min-w-0 flex-1 bg-transparent text-[11px] font-bold text-slate-100 focus:outline-none truncate"
                              />
                            ) : (
                              <span className="text-[11px] font-bold flex-1 truncate">
                                {node.name}
                              </span>
                            )}
                            {isStacked && (
                              <span className="text-[8px] text-violet-300 shrink-0">
                                STACK {stackPosition + 1}/{stackMembers.length}
                              </span>
                            )}
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  moveNode(node, -1);
                                }}
                                aria-label={`Move ${node.name} up`}
                                disabled={isOutput || stackStart === 0}
                                className="w-6 h-7 rounded hover:bg-white/10 disabled:opacity-20 flex items-center justify-center"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  moveNode(node, 1);
                                }}
                                aria-label={`Move ${node.name} down`}
                                disabled={
                                  isOutput ||
                                  stackEnd >=
                                    (outputIndex >= 0
                                      ? outputIndex - 1
                                      : nodes.length - 1)
                                }
                                className="w-6 h-7 rounded hover:bg-white/10 disabled:opacity-20 flex items-center justify-center"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  joinNode(node, -1);
                                }}
                                aria-label={`Join ${node.name} up`}
                                disabled={
                                  isOutput ||
                                  nodeIndex === 0 ||
                                  isOutputNode(nodes[nodeIndex - 1])
                                }
                                className="w-6 h-7 rounded hover:bg-violet-500/15 text-violet-200 disabled:opacity-20 flex items-center justify-center"
                              >
                                <ArrowUpToLine className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  joinNode(node, 1);
                                }}
                                aria-label={`Join ${node.name} down`}
                                disabled={
                                  isOutput ||
                                  nodeIndex === nodes.length - 1 ||
                                  isOutputNode(nodes[nodeIndex + 1])
                                }
                                className="w-6 h-7 rounded hover:bg-violet-500/15 text-violet-200 disabled:opacity-20 flex items-center justify-center"
                              >
                                <ArrowDownToLine className="w-3 h-3" />
                              </button>
                              {!isOutput && (
                                <>
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      duplicateNode(node, true);
                                    }}
                                    aria-label={`Duplicate linked ${node.name}`}
                                    title="Duplicate-Link · shared value"
                                    className="w-6 h-7 rounded hover:bg-sky-500/15 text-sky-200 flex items-center justify-center text-[9px] font-bold"
                                  >
                                    DL
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      duplicateNode(node, false);
                                    }}
                                    aria-label={`Duplicate ${node.name}`}
                                    title="Duplicate · independent copy"
                                    className="w-6 h-7 rounded hover:bg-white/10 text-slate-300 flex items-center justify-center"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                              {isStacked && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    ungroupNode(node);
                                  }}
                                  aria-label={`Ungroup ${node.name}`}
                                  title="Split stack"
                                  className="w-6 h-7 rounded hover:bg-amber-500/15 text-amber-200 flex items-center justify-center"
                                >
                                  <Split className="w-3 h-3" />
                                </button>
                              )}
                              {!isOutput && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    removeNode(node);
                                  }}
                                  aria-label={`Remove ${node.name}`}
                                  className="w-6 h-7 rounded-md hover:bg-red-500/15 text-slate-500 hover:text-red-300 flex items-center justify-center"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {!isCollapsed && (
                            <div className="p-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
                              <div className="min-w-0 space-y-2">
                                <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                                  <ArrowDownUp className="w-3 h-3" /> Inputs
                                </div>
                                {nodeInputs.length === 0 ? (
                                  <div className="text-[10px] text-slate-600">
                                    No inputs
                                  </div>
                                ) : (
                                  nodeInputs.map((socket) => {
                                    const link = getLink(node, socket.id);
                                    const selected = link
                                      ? `${link.fromNodeId}::${link.fromSocket}`
                                      : '';
                                    const dropdownKey = `${node.id}::${socket.id}`;
                                    const isOpen = openSourceKey === dropdownKey;
                                    const sourceGroups = isOpen
                                      ? sourceGroupsFor(nodeIndex, socket.kind)
                                      : [];
                                    return (
                                      <div key={socket.id} className="space-y-1">
                                        <div className="flex items-center gap-1.5">
                                          <span
                                            className={`w-2 h-2 rounded-full shrink-0 ${getSocketDotClass(
                                              socket.kind
                                            )}`}
                                          />
                                          <span className="text-[10px] text-slate-300 truncate">
                                            {socket.label}
                                          </span>
                                        </div>
                                        <div className="relative">
                                          <button
                                            type="button"
                                            aria-label={`${node.name} ${socket.label} connection`}
                                            aria-expanded={isOpen}
                                            onClick={() =>
                                              setOpenSourceKey((current) =>
                                                current === dropdownKey
                                                  ? null
                                                  : dropdownKey
                                              )
                                            }
                                            className="w-full min-h-[30px] bg-[#111720] border border-white/10 rounded-md px-2 text-[9px] text-slate-300 flex items-center justify-between gap-2 text-left"
                                          >
                                            <span className="truncate">
                                              {selected
                                                ? (() => {
                                                    const [srcId, srcSock] =
                                                      selected.split('::');
                                                    const srcNode = nodes.find(
                                                      (item) => item.id === srcId
                                                    );
                                                    return srcNode
                                                      ? `${srcNode.name} · ${
                                                          getOutputs(srcNode).find(
                                                            (item) =>
                                                              item.id === srcSock
                                                          )?.label ?? srcSock
                                                        }`
                                                      : 'Missing source';
                                                  })()
                                                : 'Choose input source'}
                                            </span>
                                            <ChevronDown className="w-3 h-3 shrink-0 text-slate-500" />
                                          </button>
                                          {isOpen && (
                                            <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-[150] max-h-64 overflow-y-auto rounded-lg border border-white/10 bg-[#10161f] shadow-2xl p-1.5">
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  connect(node, socket.id, '');
                                                  setOpenSourceKey(null);
                                                }}
                                                className={`w-full rounded-md px-2 py-1.5 text-left text-[9px] hover:bg-white/5 ${
                                                  !selected
                                                    ? 'text-amber-200 bg-white/5'
                                                    : 'text-slate-400'
                                                }`}
                                              >
                                                Default / not connected
                                              </button>
                                              {sourceGroups.map((sourceGroup) => {
                                                const availableNodes =
                                                  sourceGroup.nodes
                                                    .map((sourceNode) => ({
                                                      ...sourceNode,
                                                      options:
                                                        sourceNode.options.filter(
                                                          (option) =>
                                                            !option.value.startsWith(
                                                              `${node.id}::`
                                                            )
                                                        ),
                                                    }))
                                                    .filter(
                                                      (sourceNode) =>
                                                        sourceNode.options.length >
                                                        0
                                                    );
                                                if (!availableNodes.length)
                                                  return null;
                                                return (
                                                  <section
                                                    key={`${sourceGroup.title}-${sourceGroup.nodes[0]?.id}`}
                                                    className="mt-1.5"
                                                  >
                                                    <div className="px-2 py-1 text-[8px] font-bold tracking-[0.14em] text-slate-500 uppercase border-t border-white/5">
                                                      {sourceGroup.title}
                                                      {sourceGroup.stacked
                                                        ? ' · Stack'
                                                        : ''}
                                                    </div>
                                                    <div
                                                      className={
                                                        sourceGroup.stacked
                                                          ? 'ml-1 border-l border-violet-400/30 pl-1'
                                                          : ''
                                                      }
                                                    >
                                                      {availableNodes.map(
                                                        (sourceNode) => (
                                                          <div
                                                            key={sourceNode.id}
                                                            className="mb-0.5"
                                                          >
                                                            {sourceGroup.stacked && (
                                                              <div className="px-2 pt-1 text-[8px] text-violet-300/80 truncate">
                                                                {sourceNode.name}
                                                              </div>
                                                            )}
                                                            {sourceNode.options.map(
                                                              (option) => (
                                                                <button
                                                                  key={option.value}
                                                                  type="button"
                                                                  onClick={() => {
                                                                    connect(
                                                                      node,
                                                                      socket.id,
                                                                      option.value
                                                                    );
                                                                    setOpenSourceKey(
                                                                      null
                                                                    );
                                                                  }}
                                                                  className={`w-full rounded-md px-2 py-1.5 text-left text-[9px] flex items-center justify-between gap-2 hover:bg-white/5 ${
                                                                    selected ===
                                                                    option.value
                                                                      ? 'bg-amber-400/10 text-amber-200'
                                                                      : 'text-slate-300'
                                                                  }`}
                                                                >
                                                                  <span className="truncate">
                                                                    {sourceGroup.stacked
                                                                      ? option.label
                                                                      : `${sourceNode.name} · ${option.label}`}
                                                                  </span>
                                                                  {selected ===
                                                                    option.value && (
                                                                    <CircleDot className="w-3 h-3 shrink-0" />
                                                                  )}
                                                                </button>
                                                              )
                                                            )}
                                                          </div>
                                                        )
                                                      )}
                                                    </div>
                                                  </section>
                                                );
                                              })}
                                            </div>
                                          )}
                                        </div>
                                        {renderInputDefault?.(
                                          node,
                                          socket,
                                          Boolean(link)
                                        )}
                                      </div>
                                    );
                                  })
                                )}

                                {renderNodeControls?.(node, {
                                  getLink: (socketId) => getLink(node, socketId),
                                })}
                              </div>

                              <div className="min-w-0 space-y-2 border-l border-white/5 pl-2">
                                <div className="text-[9px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                                  <Cable className="w-3 h-3" /> Outputs
                                </div>
                                {nodeOutputs.map((socket) => (
                                  <div
                                    key={socket.id}
                                    className="flex items-center justify-end gap-1.5"
                                  >
                                    <span className="text-[10px] text-slate-300 text-right truncate">
                                      {socket.label}
                                    </span>
                                    <span
                                      className={`w-2 h-2 rounded-full shrink-0 ${getSocketDotClass(
                                        socket.kind
                                      )}`}
                                    />
                                  </div>
                                ))}
                                {nodeOutputs.length === 0 && (
                                  <span className="text-[10px] text-slate-600">
                                    No outputs
                                  </span>
                                )}
                                {renderOutputsExtra?.(node)}
                              </div>
                            </div>
                          )}

                          {isStacked && !isCollapsed && (
                            <div className="px-3 pb-1 text-[8px] text-violet-300/70">
                              Cascade stack · Split to ungroup
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>

                  <div className="mt-5 rounded-xl border border-white/10 bg-[#181f28] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-2">
                      Connections · Socket labels
                    </div>
                    {links.length === 0 ? (
                      <div className="text-[10px] text-slate-600">
                        No connections yet.
                      </div>
                    ) : (
                      links.map((link) => {
                        const source = nodes.find(
                          (n) => n.id === link.fromNodeId
                        );
                        const target = nodes.find((n) => n.id === link.toNodeId);
                        const sourceSocket = source
                          ? getOutputs(source).find(
                              (s) => s.id === link.fromSocket
                            )?.label
                          : link.fromSocket;
                        const targetSocket = target
                          ? getInputs(target).find((s) => s.id === link.toSocket)
                              ?.label
                          : link.toSocket;
                        return (
                          <div
                            key={link.id}
                            className="text-[10px] text-slate-300 py-1 flex flex-wrap items-center gap-1.5"
                          >
                            <span className="text-amber-200">
                              {source?.name ?? 'Missing node'}
                            </span>
                            <span className="text-slate-500">
                              [{sourceSocket}]
                            </span>
                            <span className="text-slate-500">→</span>
                            <span className="text-sky-200">
                              {target?.name ?? 'Missing node'}
                            </span>
                            <span className="text-slate-500">
                              [{targetSocket}]
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </main>
      </div>

      {footerContent}
    </div>
  );
}
