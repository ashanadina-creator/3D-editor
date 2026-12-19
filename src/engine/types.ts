export type Vec3 = [number, number, number];

export interface MeshVertex {
  id: number;
  pos: Vec3;
}

export interface MeshFace {
  id: number;
  vertIds: number[];
  uvs?: [number, number][];
}

export interface MeshData {
  vertices: MeshVertex[];
  faces: MeshFace[];
  nextVertId: number;
  nextFaceId: number;
}

export type EdgeKey = string; // canonical `${minVertId}:${maxVertId}`

export type SelectionMode = 'object' | 'vertex' | 'edge' | 'face';
export type SelectionToolMode = 'single' | 'rectangle' | 'brush';
export type TransformMode = 'select' | 'translate' | 'rotate' | 'scale' | 'extrude' | 'smear';
export type ShadingMode = 'solid' | 'wireframe' | 'xray';
export type CameraProjection = 'perspective' | 'orthographic';

export interface SmearSettings {
  radius: number;
  strength: number;
  affectBackfaces: boolean;
  constantScreenSize: boolean;
}

export interface VertexDisplaySettings {
  size: number;
  constantScreenSize: boolean;
}

export type ProportionalFalloff = 'smooth' | 'linear' | 'sharp' | 'root' | 'constant';

export interface ProportionalEditingSettings {
  enabled: boolean;
  radius: number;
  falloff: ProportionalFalloff;
}

export interface MirrorConfig {
  enabled: boolean;
  axisX: boolean;
  axisY: boolean;
  axisZ: boolean;
  mergeCenter: boolean;
  mergeThreshold: number;
  bisect: boolean;
  preventCrossing?: boolean;
  offsetX?: number;
  offsetY?: number;
  offsetZ?: number;
}

export type SubdivideModifierMode = 'catmull' | 'simple';

export interface SubdivideModifierConfig {
  enabled: boolean;
  levels: number;
  mode: SubdivideModifierMode;
}

export interface SmoothModifierConfig {
  enabled: boolean;
  factor: number;
  iterations: number;
  preserveVolume: boolean;
}

export type ShrinkwrapMode = 'outside' | 'outsideSurface' | 'onSurface';

export interface ShrinkwrapModifierConfig {
  enabled: boolean;
  targetObjectId: string | null;
  mode: ShrinkwrapMode;
  offset: number;
}

export type ReferencePlaneType = 'front' | 'side' | 'top';
export type ReferenceView = 'front' | 'back' | 'right' | 'top';
export type ReferenceDisplayMode = 'plane' | 'overlay';
export type ReferenceOverlayLayer = 'behind' | 'front';

export interface ReferenceImage {
  id: string;
  name: string;
  dataUrl: string;
  plane: ReferencePlaneType;
  displayMode: ReferenceDisplayMode;
  view: ReferenceView;
  overlayLayer: ReferenceOverlayLayer;
  opacity: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  flipX: boolean;
  visible: boolean;
  locked: boolean;
  aspect: number;
}

export type PaintBrushTool = 'brush' | 'eraser' | 'fill';

export interface PaintSettings {
  enabled: boolean;
  tool: PaintBrushTool;
  color: string;
  size: number;
  opacity: number;
  showUvOverlay: boolean;
}

export interface VertexGroup {
  id: string;
  name: string;
  vertexIds: number[];
  hidden: boolean;
  locked?: boolean;
  isDefault?: boolean;
  parentGroupId?: string;
}

export type MaterialNodeType = 'solidColor' | 'imageTexture' | 'value' | 'diffuse' | 'principled' | 'bump' | 'normalMap' | 'math' | 'output';

export interface MaterialNode {
  id: string;
  type: MaterialNodeType;
  name: string;
  color?: string;
  imageDataUrl?: string;
  imageName?: string;
  imageBlockId?: string;
  uvMapping?: 'uv' | 'planar' | 'cubic' | 'spherical';
  value?: number;
  metallic?: number;
  roughness?: number;
  specular?: number;
  strength?: number;
  distance?: number;
  operation?: 'add' | 'subtract' | 'multiply' | 'divide';
  position?: { x: number; y: number };
  stackId?: string;
  linkGroupId?: string;
  linkGroupColor?: string;
}

export interface MaterialLink {
  id: string;
  fromNodeId: string;
  fromSocket: string;
  toNodeId: string;
  toSocket: string;
}

export interface SceneObject {
  id: string;
  name: string;
  mesh: MeshData;
  origin?: Vec3;
  color: string;
  roughness: number;
  metalness: number;
  materialNodes?: MaterialNode[];
  materialLinks?: MaterialLink[];
  opacity?: number;
  alphaMaskDataUrl?: string;
  bumpMapDataUrl?: string;
  bumpScale?: number;
  mirror: MirrorConfig;
  subdivide?: SubdivideModifierConfig;
  smoothMod?: SmoothModifierConfig;
  shrinkwrap?: ShrinkwrapModifierConfig;
  smoothShading: boolean;
  visible: boolean;
  textureDataUrl?: string;
  vertexGroups?: VertexGroup[];
}

export type PrimitiveType = 'cube' | 'cylinder' | 'sphere' | 'torus' | 'plane' | 'archDemo';

export interface BridgeSettings {
  segments: number;
  twist: number;
  bulge: number;
}

export interface LoopCutSettings {
  cuts: number;
  slide: number;
}

export interface SubdivideToolSettings {
  levels: number;
}

export interface ActiveExtrudeSession {
  objectId: string;
  baseMesh: MeshData;
  mode: 'face' | 'edge' | 'vertex';
  extrudedVertIds: number[];
  vertNormals: Record<number, Vec3>;
  initialPositions: Record<number, Vec3>;
  center: Vec3;
  distance: number;
  inset: number;
}

export interface ActiveBridgeSession {
  objectId: string;
  baseMesh: MeshData;
  loopAEdgeKeys: EdgeKey[];
  loopBEdgeKeys: EdgeKey[];
  segments: number;
  twist: number;
  bulge: number;
}

export interface ActiveLoopCutSession {
  objectId: string;
  baseMesh: MeshData;
  edgeKey: EdgeKey;
  slide: number;
  cuts: number;
}
