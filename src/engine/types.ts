export type Vec3 = [number, number, number];

export interface MeshVertexAttrs {
  /** Painted path mask [0..1] (e.g. terrain dirt trail). */
  path?: number;
  /** Painted river/water mask [0..1] (e.g. terrain river gorge). */
  river?: number;
  /** Concavity/crevice factor [0..1] (0 = ridge, 0.5 = flat, 1 = deep crevice). */
  cavity?: number;
}

export interface MeshVertex {
  id: number;
  pos: Vec3;
  attrs?: MeshVertexAttrs;
}

export interface MeshFace {
  id: number;
  vertIds: number[];
  uvs?: [number, number][];
}

/**
 * A relative shape key stores per-vertex position offsets from the Basis mesh.
 * Vertex IDs are used instead of array indices so topology edits remain addressable.
 */
export interface ShapeKey {
  id: string;
  name: string;
  /** Vertex position offsets relative to the Basis mesh, keyed by MeshVertex.id. */
  vertexOffsets: Record<number, Vec3>;
  value: number;
  sliderMin: number;
  sliderMax: number;
  mute: boolean;
  /** Optional vertex-group ID used to mask this key's influence. */
  vertexGroupId?: string | null;
}

export interface MeshData {
  vertices: MeshVertex[];
  faces: MeshFace[];
  nextVertId: number;
  nextFaceId: number;
  /** Optional shape keys. Missing data in older projects is treated as Basis-only. */
  shapeKeys?: ShapeKey[];
  /** ID of the currently active shape key; null/undefined means Basis. */
  activeShapeKeyId?: string | null;
}

export type EdgeKey = string; // canonical `${minVertId}:${maxVertId}`

export type SelectionMode = 'object' | 'group' | 'vertex' | 'edge' | 'face' | 'bone';
export type SelectionToolMode = 'single' | 'rectangle' | 'brush' | 'shortestPath' | 'cursor';
export type CursorTrackingMode = 'mouse' | 'fixed';
export interface CursorSelectionSettings {
  trackingMode: CursorTrackingMode;
  radius: number;
  magnet: boolean;
  magnetMultiSelect: boolean;
  hideMouse: boolean;
}
export type SelectionHighlightMode = 'edges' | 'outline' | 'screenOutline';
export type BuiltInGizmoOrientation = 'default' | 'world' | 'local' | 'normal' | 'gimbal' | 'view' | 'parent';
export type GizmoOrientation = BuiltInGizmoOrientation | `custom:${string}`;

export type CustomOrientationSource =
  | { kind: 'object'; objectId: string; objectName?: string }
  | { kind: 'faces'; objectId: string; faceIds: number[]; objectName?: string }
  | {
      kind: 'faceGroup';
      objectId: string;
      faceGroupId: string;
      faceGroupName?: string;
      objectName?: string;
    };

export interface CustomTransformOrientation {
  id: string;
  name: string;
  /** Orthonormal basis quaternion [x, y, z, w] saved as snapshot/fallback. */
  quaternion: [number, number, number, number];
  /** Source entity so the orientation can track live updates cleanly. */
  source: CustomOrientationSource;
  /** When true (default), recompute live from the source object/faces/faceGroup. */
  live?: boolean;
}

export type BasicTransformMode = 'translate' | 'rotate' | 'scale';
export type TransformMode = 'select' | 'translate' | 'rotate' | 'scale' | 'extrude' | 'pie' | 'smear';
export type PendingTransformMode = 'translate' | 'rotate' | 'scale' | 'extrude';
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
  /** Keep curve control points & Bezier handles the same screen size when zooming. */
  curveConstantScreenSize?: boolean;
  /** Size multiplier for curve control points & Bezier handles (default 1). */
  curvePointSize?: number;
}

export type ProportionalFalloff =
  | 'smooth'
  | 'sphere'
  | 'root'
  | 'inverseSquare'
  | 'sharp'
  | 'linear'
  | 'constant'
  | 'random';

export interface ProportionalEditingSettings {
  enabled: boolean;
  radius: number;
  falloff: ProportionalFalloff;
  /** Multiplier applied to non-selected influenced vertices [0..2], default 1. */
  strength?: number;
  /** Propagate falloff strictly along connected mesh edges (geodesic distance). */
  connectedOnly?: boolean;
  /** Measure falloff distance on the camera view plane (2D cylinder). */
  projected?: boolean;
  /** Show the falloff radius ring/sphere and affected-vertex heatmap in viewport. */
  showOverlay?: boolean;
}

export type SnapTargetMode = 'increment' | 'vertex' | 'edge' | 'edgeMid' | 'face';

export interface SnapSettings {
  enabled: boolean;
  target: SnapTargetMode;
  /** Grid / increment step size in world units for Move snapping. */
  incrementStep: number;
  /** Snap to world grid multiples instead of relative drag deltas (increment mode). */
  absoluteGridSnap: boolean;
  /** Angle step in degrees for Rotate snapping. */
  rotateStepDeg: number;
  /** Scale step increment for Scale snapping. */
  scaleStep: number;
  /** Enable snapping during Move operations. */
  affectMove: boolean;
  /** Enable snapping during Rotate operations. */
  affectRotate: boolean;
  /** Enable snapping during Scale operations. */
  affectScale: boolean;
  /** Screen-space search radius in CSS pixels for geometry targets. */
  radiusPx: number;
  /** Allow snapping to unselected elements of the active mesh in Edit Mode. */
  includeSelf: boolean;
}

export interface AutoMergeSettings {
  enabled: boolean;
  /** Maximum distance in world units for vertices to merge automatically on commit. */
  threshold: number;
  /** When true, keep stationary (unmoved) vertex position instead of averaging with moved vertex. */
  preferStationary: boolean;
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
  /** Blender-style Clipping: lock vertices touching the symmetry plane so they cannot detach. */
  clipping?: boolean;
  /** Prevent editing geometry generated on mirrored sides in Edit Mode. */
  lockMirroredSide?: boolean;
  offsetX?: number;
  offsetY?: number;
  offsetZ?: number;
  /** Object-local rotation quaternion [x, y, z, w] for mirror planes (updated on Object Mode rotate). */
  localRotation?: [number, number, number, number];
  /** Object-local scale [x, y, z] for mirror plane offsets (updated on Object Mode scale). */
  localScale?: [number, number, number];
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

export interface LaplacianSmoothModifierConfig {
  enabled: boolean;
  lambdaFactor: number;
  lambdaBorder: number;
  iterations: number;
  preserveVolume: boolean;
  normalized: boolean;
}

export type ShrinkwrapMode = 'outside' | 'outsideSurface' | 'onSurface';

export interface ShrinkwrapModifierConfig {
  enabled: boolean;
  targetObjectId: string | null;
  mode: ShrinkwrapMode;
  offset: number;
}

export type DisplaceTextureType = 'noise' | 'wave' | 'clouds';
export type DisplaceDirection = 'normal' | 'x' | 'y' | 'z';
export type DisplaceTextureMapping = 'uv' | 'generated';
export type DisplaceTextureExtension = 'repeat' | 'extend';
export interface DisplaceModifierConfig {
  enabled: boolean;
  strength: number;
  midlevel: number;
  scale: number;
  detail: number;
  textureType: DisplaceTextureType;
  direction: DisplaceDirection;
  /** Optional grayscale height map stored as compact base64 8-bit pixels. */
  heightMapData?: string;
  heightMapWidth?: number;
  heightMapHeight?: number;
  heightMapName?: string;
  mapping?: DisplaceTextureMapping;
  extension?: DisplaceTextureExtension;
}

export type SkinningMode = 'linear' | 'dualQuaternion';

export interface BoneWeightEntry {
  boneId: string;
  weight: number;
}

export interface ArmatureModifierConfig {
  enabled: boolean;
  armatureId: string | null;
  skinningMode: SkinningMode;
  preserveVolume: boolean;
  autoWeightFalloff: number;
  weights?: Record<number, BoneWeightEntry[]>;
}

export interface GeometryNodesModifierConfig {
  enabled: boolean;
  /** Optional shared Data-Block ID (mirrors SceneObject.geometryNodeBlockId). */
  blockId?: string;
  /** Base object origin recorded when a purely procedural graph was attached (preserves Object Mode translation). */
  baseOrigin?: Vec3;
}

export type CurveType = 'catmull' | 'bezier' | 'poly';
export type CurveProfileType = 'round' | 'plane' | 'flat' | 'square' | 'ribbon';
export type CurveDeformAxis = 'x' | 'y' | 'z' | '-x' | '-y' | '-z';

export interface CurvePoint {
  id: string;
  /** Local position relative to the Curve object's origin. */
  pos: Vec3;
  /** Optional Bezier incoming handle offset relative to pos. */
  handleIn?: Vec3;
  /** Optional Bezier outgoing handle offset relative to pos. */
  handleOut?: Vec3;
  /** When true, handleIn and handleOut move independently (cusp/corner anchor like Photoshop). */
  handleBroken?: boolean;
  /** Per-point cross-section radius multiplier (default 1). */
  radius?: number;
  /** Per-point twist/tilt angle in radians (default 0). */
  tilt?: number;
  /** Optional surface normal captured when drawing on a mesh surface. */
  normal?: Vec3;
}

export interface CurveGeometryConfig {
  enabled: boolean;
  profile: CurveProfileType;
  /** Tube radius or half-thickness of profile. */
  depth: number;
  /** Extra half-width for flat/ribbon/square profiles. */
  extrude: number;
  /** Number of radial segments around a round profile (3..24). */
  bevelResolution: number;
  fillCaps: boolean;
  /** Start radius taper multiplier (0..1). */
  taperStart: number;
  /** End radius taper multiplier (0..1). */
  taperEnd: number;
}

export interface CurveData {
  type: CurveType;
  points: CurvePoint[];
  cyclic: boolean;
  /** Subdivisions per spline span. */
  resolution: number;
  /** Offset along captured surface normals when drawing on meshes. */
  surfaceOffset?: number;
  geometry: CurveGeometryConfig;
}

export interface CurveModifierConfig {
  enabled: boolean;
  curveObjectId: string | null;
  deformAxis: CurveDeformAxis;
  /** Slide offset along the curve arc length (world units). */
  offset: number;
  /** Stretch mesh along the deform axis to match total curve length. */
  fitToCurve: boolean;
  /** Scale mesh cross-section by curve point radius. */
  useRadius: boolean;
  /** Rotate mesh cross-section by curve point tilt. */
  useTwist: boolean;
  /** Extra twist offset in radians applied across the curve. */
  twistOffset: number;
}

export interface BoneData {
  id: string;
  name: string;
  parentId: string | null;
  head: Vec3;
  tail: Vec3;
  roll?: number;
  side?: 'center' | 'left' | 'right';
  poseRotation: Vec3; // Euler XYZ radians relative to rest pose
  posePosition: Vec3; // Translation offset in world/parent space relative to rest pose
  poseScale: Vec3;
}

export interface IKChain {
  id: string;
  name: string;
  enabled: boolean;
  effectorBoneId: string; // Tip bone (e.g. forearm.L / shin.L)
  childBoneId?: string | null; // Optional hand/foot bone attached to effector tail
  chainLength: number; // Number of bones solved (default 2)
  targetPos: Vec3; // World-space IK target handle
  polePos: Vec3 | null; // World-space pole vector target (elbow / knee direction)
  targetObjectId?: string | null; // Linked Empty controller SceneObject ID for target
  poleObjectId?: string | null; // Linked Empty controller SceneObject ID for pole
  weight: number; // 0..1 blend between FK and IK
  iterations: number; // Used by FABRIK when chainLength !== 2
}

export type ConstraintKind =
  | 'ik'
  | 'copyLocation'
  | 'copyRotation'
  | 'copyScale'
  | 'limitLocation'
  | 'trackTo'
  | 'floor';

export type ConstraintOwnerKind = 'object' | 'bone';

export type ConstraintTrackAxis = 'z' | '-z' | 'y' | '-y' | 'x' | '-x';

export interface ConstraintIKConfig {
  childBoneId?: string | null;
  chainLength: number;
  targetPos: Vec3;
  polePos: Vec3 | null;
  targetObjectId?: string | null;
  poleObjectId?: string | null;
  iterations: number;
}

export interface ConstraintDefinition {
  id: string;
  name: string;
  kind: ConstraintKind;
  enabled: boolean;
  influence: number; // 0..1
  ownerKind: ConstraintOwnerKind;
  ownerId: string; // objectId (for object constraints) or armatureId (for bone constraints)
  ownerBoneId?: string; // effector boneId when kind === 'ik'
  targetObjectId?: string | null;
  useX?: boolean;
  useY?: boolean;
  useZ?: boolean;
  useOffset?: boolean;
  offset?: Vec3;
  useMinX?: boolean;
  minX?: number;
  useMaxX?: boolean;
  maxX?: number;
  useMinY?: boolean;
  minY?: number;
  useMaxY?: boolean;
  maxY?: number;
  useMinZ?: boolean;
  minZ?: number;
  useMaxZ?: boolean;
  maxZ?: number;
  trackAxis?: ConstraintTrackAxis;
  floorOffset?: number;
  ik?: ConstraintIKConfig;
}

export interface BoneKeyframeValue {
  rotation?: Vec3;
  position?: Vec3;
}

export interface IKKeyframeValue {
  targetPos?: Vec3;
  polePos?: Vec3 | null;
}

export interface SkeletalKeyframe {
  id: string;
  time: number; // seconds
  bones: Record<string, BoneKeyframeValue>;
  ik?: Record<string, IKKeyframeValue>;
}

export interface SkeletalAnimationClip {
  id: string;
  name: string;
  duration: number;
  loop: boolean;
  interpolation: 'linear' | 'smooth';
  keyframes: SkeletalKeyframe[];
}

export interface ArmatureData {
  id: string;
  name: string;
  visible: boolean;
  xRay: boolean;
  poseMode: boolean;
  showWeights: boolean;
  bones: BoneData[];
  ikChains: IKChain[];
  animations: SkeletalAnimationClip[];
  activeAnimationId: string | null;
  /** Optional single ObjectGroup ID (an armature can belong to at most one group). */
  groupId?: string;
  /** Optional primary SceneCollection folder ID organizing this armature (kept in sync with collectionIds[0]). */
  collectionId?: string;
  /** Optional list of SceneCollection folder IDs when linked to multiple collections. */
  collectionIds?: string[];
  /** Opt-in mark: allows this armature to be linked into multiple collections via checkboxes. */
  allowMultiCollection?: boolean;
}

export type RigSelection =
  | { kind: 'armature'; armatureId: string }
  | { kind: 'bone'; armatureId: string; boneId: string }
  | { kind: 'ikTarget'; armatureId: string; ikId: string }
  | { kind: 'ikPole'; armatureId: string; ikId: string }
  | null;

export type AnimationEasing =
  | 'linear'
  | 'smooth'
  | 'easeIn'
  | 'easeOut'
  | 'easeInOut'
  | 'bounce'
  | 'step';

export type AnimationTrackKind =
  | 'object'
  | 'material'
  | 'modifier'
  | 'camera'
  | 'armature'
  | 'property';

export type AnimatableValue = number | string | boolean;
export type AnimatableValueType = 'number' | 'color' | 'text' | 'boolean';

export interface AnimationPropertyValue {
  value: AnimatableValue;
  valueType: AnimatableValueType;
}

export interface AnimationObjectValue {
  posOffset?: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  visible?: boolean;
}

export interface AnimationMaterialValue {
  color?: string;
  opacity?: number;
  roughness?: number;
  metalness?: number;
}

export interface AnimationModifierValue {
  smoothFactor?: number;
  shrinkwrapOffset?: number;
}

export interface AnimationCameraValue {
  position?: Vec3;
  target?: Vec3;
}

export interface AnimationTrackKeyframe {
  id: string;
  time: number; // seconds
  easing?: AnimationEasing;
  object?: AnimationObjectValue;
  material?: AnimationMaterialValue;
  modifier?: AnimationModifierValue;
  camera?: AnimationCameraValue;
  property?: AnimationPropertyValue;
}

export interface AnimationTrack {
  id: string;
  name: string;
  kind: AnimationTrackKind;
  targetId: string; // objectId, armatureId, 'active-camera', or unique propertyId
  muted: boolean;
  color: string;
  // Optional skeletal clip playback settings when kind === 'armature'
  clipId?: string | null;
  speed?: number;
  // Optional metadata for generic property tracks when kind === 'property'
  propertyType?: AnimatableValueType;
  // Optional world-origin snapshot when kind === 'object' so moved objects record exact delta without double-applying
  baseOrigin?: Vec3;
  // Optional Action strip window in seconds so sequenced strips don't overwrite each other outside their range
  clipStart?: number;
  clipEnd?: number;
  // Optional Action clipRef ID so overlapping same-object strips can blend via BlendSpace1D
  sourceRefId?: string;
  keyframes: AnimationTrackKeyframe[];
}

export interface ObjectAnimationClip {
  id: string;
  name: string;
  objectId: string;
  duration?: number;
  tracks: AnimationTrack[];
}

export interface SceneActionClipRef {
  id: string;
  objectId: string;
  clipId: string;
  startOffset?: number; // seconds
  /** Playback time scale (> 1 stretches the track slower, < 1 compresses it faster). */
  timeScale?: number;
  muted?: boolean;
}

export type BlendSpace1DMode = 'crossfade' | 'manual';
export type BlendSpace1DCurve = 'linear' | 'smooth' | 'easeIn' | 'easeOut';

export interface BlendSpace1DPoint {
  refId: string;
  position: number;
}

export interface ActionBlendSpace1D {
  /** Deterministic key for the overlapping same-object strip pair, e.g. `${objectId}::${refA}|${refB}` */
  id: string;
  objectId: string;
  refIds: string[];
  mode: BlendSpace1DMode;
  curve: BlendSpace1DCurve;
  minSpace: number;
  maxSpace: number;
  /** Godot-style 1D blend_position used when mode === 'manual' */
  blendPosition: number;
  /** Positions of each overlapping clip along the 1D axis */
  points: BlendSpace1DPoint[];
  /** Optional flip direction for automatic crossfade across the overlap window */
  reverse?: boolean;
}

export interface SceneActionItem {
  id: string;
  name: string;
  duration: number; // seconds
  clipRefs: SceneActionClipRef[];
  /** Non-object tracks inside this action (camera, scene property, standalone armature). */
  sharedTracks?: AnimationTrack[];
  /** Saved Godot-style BlendSpace1D configs for overlapping same-object strips. */
  blendSpaces?: ActionBlendSpace1D[];
}

export interface SceneAnimationState {
  duration: number; // seconds
  fps: 12 | 24 | 30 | 60;
  loop: boolean;
  speed: number; // 0.25 .. 2.0
  autoKey: boolean;
  defaultEasing: AnimationEasing;
  tracks: AnimationTrack[];
  /** Per-object animation clips owned strictly by individual objects. */
  objectClips?: ObjectAnimationClip[];
  /** Currently selected clip ID per object inside the Animasi tab. */
  activeClipByObject?: Record<string, string>;
  /** Cutscene/Action definitions combining animations across multiple objects. */
  actions?: SceneActionItem[];
  /** Currently active Action ID. */
  activeActionId?: string | null;
}

export interface AnimatedObjectPreviewState {
  posOffset: Vec3;
  rotation: Vec3;
  scale: Vec3;
  visible?: boolean;
  color?: string;
  opacity?: number;
  roughness?: number;
  metalness?: number;
}

export interface AnimatedCameraPreviewState {
  position: Vec3;
  target: Vec3;
}

export interface AnimationFramePreview {
  armatures?: ArmatureData[];
  objects?: Record<string, AnimatedObjectPreviewState>;
  camera?: AnimatedCameraPreviewState | null;
  properties?: Record<string, AnimatableValue>;
}

export type ReferencePlaneType = 'front' | 'side' | 'top';
export type ReferenceView = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom';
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

export interface VertexGroupCollection {
  id: string;
  name: string;
  collapsed?: boolean;
  parentCollectionId?: string;
}

export interface VertexGroup {
  id: string;
  name: string;
  vertexIds: number[];
  hidden: boolean;
  locked?: boolean;
  /** Opt-out mark: when true, vertices in this group cannot be collected by groups in other collections. */
  exclusive?: boolean;
  /** Optional VertexGroupCollection folder ID (undefined = Root / Default collection). */
  collectionId?: string;
  isDefault?: boolean;
  parentGroupId?: string;
}

export interface EdgeGroup {
  id: string;
  name: string;
  edgeKeys: EdgeKey[];
  /** Highlight member edges in the 3D viewport even when not selected. */
  highlight: boolean;
  /** Mark member edges as UV seams used by UV unwrap. */
  markSeam?: boolean;
  /** Mark member edges as sharp creases for Catmull-Clark Subdivide modifier. */
  markCrease?: boolean;
  /** Crease weight (0..1, default 1) when markCrease is enabled. */
  creaseWeight?: number;
  /** Optional custom highlight hex color. */
  color?: string;
  locked?: boolean;
}

export interface FaceGroup {
  id: string;
  name: string;
  faceIds: number[];
  /** Highlight member faces in the 3D viewport even when not selected. */
  highlight: boolean;
  /** Optional custom highlight hex color. */
  color?: string;
  locked?: boolean;
}

export type TextureProjection = 'uv' | 'generated' | 'object' | 'normal' | 'spherical' | 'planar' | 'cubic';
export type MappingVectorType = 'point' | 'texture' | 'vector';
export type MixBlendMode = 'mix' | 'multiply' | 'add' | 'overlay' | 'subtract' | 'screen';
export type WaveDirection = 'y' | 'x' | 'z' | 'diagonal';
export type GradientType = 'linear' | 'quadratic' | 'spherical' | 'radial';
export type VectorMathOperation =
  | 'add'
  | 'subtract'
  | 'multiply'
  | 'scale'
  | 'normalize'
  | 'dot'
  | 'length';
export type MaterialMathOperation =
  | 'add'
  | 'subtract'
  | 'multiply'
  | 'divide'
  | 'power'
  | 'min'
  | 'max'
  | 'modulo'
  | 'abs'
  | 'sin'
  | 'cos';
export type ClampMode = 'minmax' | 'range';
export type VertexAttributeName = 'cavity' | 'path' | 'river' | 'height' | 'slope';
export interface ColorRampStop {
  pos: number;
  color: string;
}

export type MaterialNodeType =
  | 'solidColor'
  | 'imageTexture'
  | 'textureCoordinate'
  | 'geometry'
  | 'fresnel'
  | 'vertexColor'
  | 'mapping'
  | 'vectorMath'
  | 'noiseTexture'
  | 'waveTexture'
  | 'voronoiTexture'
  | 'checkerTexture'
  | 'gradientTexture'
  | 'mixColor'
  | 'hueSaturation'
  | 'brightContrast'
  | 'invertColor'
  | 'mapRange'
  | 'colorRamp'
  | 'math'
  | 'clamp'
  | 'separateColor'
  | 'combineColor'
  | 'value'
  | 'diffuse'
  | 'principled'
  | 'emission'
  | 'mixShader'
  | 'bump'
  | 'normalMap'
  | 'output';

export interface MaterialNode {
  id: string;
  type: MaterialNodeType;
  name: string;
  color?: string;
  imageDataUrl?: string;
  imageName?: string;
  imageBlockId?: string;
  /** @deprecated Migrated to a separate Texture Coordinate node wired into Image Texture -> Vector. Kept for reading legacy .zeliya files. */
  uvMapping?: 'uv' | 'planar' | 'cubic' | 'spherical';
  /** Mapping node transform mode matching Blender's Mapping node. */
  mappingType?: MappingVectorType;
  /** Mapping node translation offset [X, Y, Z]. */
  location?: [number, number, number];
  /** Mapping node Euler rotation in degrees [X, Y, Z]. */
  rotation?: [number, number, number];
  /** Mapping node scale/tiling [X, Y, Z]. */
  scale?: [number, number, number];
  /** Map Range fields. */
  fromMin?: number;
  fromMax?: number;
  toMin?: number;
  toMax?: number;
  interpolation?: 'linear' | 'smooth';
  clamp?: boolean;
  /** Procedural Noise / Wave / Voronoi / Checker Texture fields. */
  scaleValue?: number;
  detail?: number;
  distortion?: number;
  randomness?: number;
  waveDirection?: WaveDirection;
  gradientType?: GradientType;
  /** Fresnel & Attribute fields. */
  ior?: number;
  attributeName?: VertexAttributeName;
  /** Color Ramp stops sorted by pos [0..1]. */
  rampStops?: ColorRampStop[];
  /** Mix Color fields. */
  blendMode?: MixBlendMode;
  factor?: number;
  colorA?: string;
  colorB?: string;
  /** Hue/Saturation/Value fields. */
  hue?: number;
  saturation?: number;
  valueAdjust?: number;
  /** Bright/Contrast fields. */
  brightness?: number;
  contrast?: number;
  /** Invert Color factor. */
  invertFactor?: number;
  /** Clamp node fields. */
  clampMin?: number;
  clampMax?: number;
  clampType?: ClampMode;
  /** Combine Color scalar fields. */
  rgbR?: number;
  rgbG?: number;
  rgbB?: number;
  /** Vector Math fields. */
  vectorOp?: VectorMathOperation;
  vectorA?: [number, number, number];
  vectorB?: [number, number, number];
  /** Emission BSDF fields. */
  emissionColor?: string;
  emissionStrength?: number;
  value?: number;
  valueA?: number;
  valueB?: number;
  metallic?: number;
  roughness?: number;
  specular?: number;
  aoIntensity?: number;
  displacementScale?: number;
  strength?: number;
  distance?: number;
  operation?: MaterialMathOperation;
  position?: { x: number; y: number };
  stackId?: string;
  linkGroupId?: string;
  linkGroupColor?: string;
  /** Optional nested child graph for parented (group) nodes. */
  childNodes?: MaterialNode[];
  childLinks?: MaterialLink[];
}

export interface MaterialLink {
  id: string;
  fromNodeId: string;
  fromSocket: string;
  toNodeId: string;
  toSocket: string;
}

export type GeometrySocketKind =
  | 'geometry'
  | 'curve'
  | 'points'
  | 'number'
  | 'vector'
  | 'boolean';

export type GeometryCompareDataType = 'float' | 'int' | 'vector';

export type GeometryCompareOperation =
  | 'lessThan'
  | 'lessEqual'
  | 'greaterThan'
  | 'greaterEqual'
  | 'equal'
  | 'notEqual';

export type GeometryCompareVectorMode =
  | 'element'
  | 'length'
  | 'average'
  | 'dotProduct'
  | 'direction';

export interface RepeatZoneItem {
  id: string;
  name: string;
  kind: GeometrySocketKind;
}

export type GeometryNodeType =
  | 'groupInput'
  | 'geoValue'
  | 'geometryInput'
  | 'selectFaceGroup'
  | 'curveLine'
  | 'curveBend'
  | 'curveDisplace'
  | 'curveSurfacePath'
  | 'curveSpawnFromPoints'
  | 'shrinkwrapCurve'
  | 'curvePreview'
  | 'repeatSplit'
  | 'radialScatter'
  | 'distributeOnMesh'
  | 'meshPrimitive'
  | 'instanceOnPoints'
  | 'rootButtress'
  | 'recursiveBranches'
  | 'curveToMesh'
  | 'pineTiers'
  | 'curveToPoints'
  | 'distributeFoliage'
  | 'joinGeometry'
  | 'transformGeometry'
  | 'setPivot'
  | 'geoMath'
  | 'compareNode'
  | 'switchNode'
  | 'repeatZone'
  | 'repeatZoneInput'
  | 'repeatZoneOutput'
  | 'geoSeed'
  | 'geoRandomValue'
  | 'wave1D'
  | 'getPointAtIndex'
  | 'surfaceEndPoint'
  | 'vectorArray'
  | 'curveFromVectors'
  | 'resolveCurveOverlap'
  | 'duplicateFaces'
  | 'getCurveAtIndex'
  | 'findNearestVertex'
  | 'slideVertex'
  | 'groupOutput';

export interface GeometryNode {
  id: string;
  type: GeometryNodeType;
  name: string;
  /** Numeric scalar value for geoValue or fallback param. */
  value?: number;
  /** Seed for deterministic procedural nodes. */
  seed?: number;
  /** Spine/curve height. */
  height?: number;
  /** Curve segment count. */
  segments?: number;
  /** Base/trunk radius. */
  radius?: number;
  /** Tip taper ratio (0..1, 1 = no taper). */
  tipRatio?: number;
  /** Root flare amount (0..1.5). */
  rootFlare?: number;
  /** Bend strength for curveBend. */
  bend?: number;
  /** Twist strength for curveBend. */
  twist?: number;
  /** Root / branch / tier / sample count. */
  count?: number;
  /** Root reach multiplier relative to base radius. */
  reach?: number;
  /** Radial tube sides. */
  radialSegments?: number;
  /** Branching recursion depth (0..3). */
  levels?: number;
  /** Branch spread angle in degrees. */
  spreadDeg?: number;
  /** Branch upward bias (-0.5..1.2). */
  upward?: number;
  /** Branch droop per step (negative bends downward, e.g. willow). */
  droop?: number;
  /** Child branch length ratio (0.3..0.95). */
  lengthRatio?: number;
  /** Child branch radius ratio (0.3..0.95). */
  radiusRatio?: number;
  /** Separate overlapping tubes vs Boolean-cut + DP welded bridge collar. */
  joinMode?: 'separate' | 'welded';
  /** Cap bottom ring of primary tube. */
  capBottom?: boolean;
  /** Foliage style: organic sculpted puffs or full-UV [0..1] rectangular leaf cards. */
  leafStyle?: 'clusters' | 'cards';
  /** Foliage density multiplier (0.2..2.5). */
  density?: number;
  /** Foliage cluster/card size multiplier. */
  size?: number;
  /** Add extra mid-branch foliage puff when density >= threshold. */
  extraDensityThreshold?: number;
  /** Add a top crown foliage anchor. */
  includeTip?: boolean;
  /** Pine tier output start/end fractions along spine. */
  startT?: number;
  endT?: number;
  /** Curve-to-points radial ring offset & count. */
  radialOffset?: number;
  radialCount?: number;
  /** Whether distributed leaf cards droop downward (willow). */
  droopCards?: boolean;
  /** Transform node vector parameters. */
  location?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  /** Math node operation. */
  operation?: 'add' | 'subtract' | 'multiply' | 'divide';
  /** Optional secondary scalar value for math/compare/switch node. */
  valueB?: number;
  /** Compare node data type (matches Blender Compare). */
  compareDataType?: GeometryCompareDataType;
  /** Compare node operator (matches Blender Compare). */
  compareOp?: GeometryCompareOperation;
  /** Compare node vector mode (matches Blender Compare). */
  compareVectorMode?: GeometryCompareVectorMode;
  /** Epsilon tolerance for equal / notEqual float/vector comparisons. */
  compareEpsilon?: number;
  /** Scalar threshold C for vector Dot Product compare mode. */
  compareC?: number;
  /** Angle threshold in degrees for vector Direction compare mode. */
  compareAngleDeg?: number;
  /** Vector A fallback for Compare / Switch nodes. */
  vectorA?: [number, number, number];
  /** Vector B fallback for Compare / Switch nodes. */
  vectorB?: [number, number, number];
  /** Switch node active socket data type (matches Blender Switch). */
  switchDataType?: GeometrySocketKind;
  /** Switch node boolean selector fallback when socket is unconnected. */
  switchValue?: boolean;
  /** Switch node boolean False fallback. */
  boolFalse?: boolean;
  /** Switch node boolean True fallback. */
  boolTrue?: boolean;
  /** Repeat Zone iteration count fallback when Iterations socket is unconnected. */
  iterations?: number;
  /** Repeat Zone state items carried across iterations (Blender 4.x Repeat Zone). */
  repeatItems?: RepeatZoneItem[];
  /** Optional Repeat Zone Inspection Index (0..iterations-1) for debugging a single step. */
  inspectionIndex?: number;
  /** Random Value node output data type (matches Blender Random Value). */
  randomDataType?: 'float' | 'int' | 'vector' | 'boolean';
  /** Random Value node ID seed offset. */
  randomId?: number;
  /** Random Value boolean probability [0..1]. */
  randomProbability?: number;
  /** Wave 1D node displacement axis. */
  waveAxis?: 'x' | 'y' | 'z' | 'random';
  /** Wave 1D node amplitude. */
  waveAmplitude?: number;
  /** Wave 1D node frequency (cycles across 0..1). */
  waveFrequency?: number;
  /** Wave 1D node phase shift (radians). */
  wavePhase?: number;
  /** Wave 1D node harmonic octaves (1..4). */
  waveOctaves?: number;
  /** Wave 1D node envelope pinning behavior. */
  waveEnvelope?: 'none' | 'rootPinned' | 'endsPinned';
  /** Get Point by Index fallback index. */
  pointIndex?: number;
  /** Get Point by Index out-of-range behavior. */
  indexWrapMode?: 'wrap' | 'clamp';
  /** Array of Vector combination strategy. */
  vectorArrayMode?: 'append' | 'bridgeEnd' | 'addRelative';
  /** Editor-API curve type for curveFromVectors (no geo setup attached). */
  editorCurveType?: CurveType;
  /** Whether curveFromVectors creates a closed/cyclic curve. */
  curveCyclic?: boolean;
  /** Non-overlap resolution strategy for resolveCurveOverlap. */
  overlapMode?: 'push' | 'reject' | 'markOnly';
  /** Keep curve root point pinned during overlap separation. */
  overlapPinStart?: boolean;
  /** Keep curve tip point pinned during overlap separation. */
  overlapPinEnd?: boolean;
  /** Minimum dot(nP, nQ) threshold so curves on opposite sides of a mesh are ignored. */
  overlapNormalDot?: number;
  /** Vertex slide constraint mode for slideVertex. */
  slideConstraint?: 'surface' | 'free';
  /** Vertex slide interpolation factor (0..1) for slideVertex. */
  slideFactor?: number;
  /** Species hint used by pine/willow defaults (purely optional). */
  speciesHint?: string;
  /** General mesh primitive shape for meshPrimitive node. */
  primitiveShape?: 'icosphere' | 'planeCard' | 'coneSkirt' | 'cylinder' | 'cube';
  /** Surface noise distortion (0..1) for meshPrimitive / curveDisplace. */
  noise?: number;
  /** Angular/positional jitter (0..1) for radialScatter / instanceOnPoints. */
  jitter?: number;
  /** Target element domain for distributeOnMesh node. */
  distributeMode?: 'faces' | 'vertices' | 'edges';
  /** Sampling strategy for distributeOnMesh (faces/edges). */
  distributeMethod?: 'random' | 'centers' | 'poisson';
  /** Minimum spacing distance for poisson / even edge sampling. */
  minDistance?: number;
  /** Offset distance along point normal when scattering on mesh elements. */
  normalOffset?: number;
  /** Image/UV pivot X coordinate [0..1] for setPivot (0 = left, 1 = right). */
  pivotU?: number;
  /** Image/UV pivot Y coordinate [0..1] for setPivot (0 = bottom, 1 = top). */
  pivotV?: number;
  /** Image-space growth axis angle in degrees for setPivot (0 = up, +90 = right, 180 = down). */
  axisAngleDeg?: number;
  /** 3D pitch/tilt angle in degrees from up (0 = straight up, 90 = horizontal/outward, 180 = drooping down). */
  tiltDeg?: number;
  /** Align instanced cards/meshes along point tangent/branch direction when available. */
  alignToNormal?: boolean;
  /** Lock pivot stem exactly on anchor point (disables random positional float offset). */
  lockPivotOrigin?: boolean;
  /** Optional Image Data-Block ID used as interactive preview inside setPivot node UI. */
  imageBlockId?: string;
  /** Target Face Group ID for selectFaceGroup node. */
  faceGroupId?: string;
  /** Optional Face Group name fallback for selectFaceGroup node. */
  faceGroupName?: string;
  /** Direction vector (e.g. gravity [0, -1, 0]) for curveSpawnFromPoints. */
  direction?: [number, number, number];
  /** Offset distance above surface for curveSurfacePath / shrinkwrapCurve. */
  surfaceOffset?: number;
  /** Curve cross-section profile for curveToMesh when sweeping CurveData[]. */
  curveProfile?: CurveProfileType;
  /** Profile thickness/radius for curveToMesh when sweeping CurveData[]. */
  curveDepth?: number;
  /** Profile width/extrude for curveToMesh when sweeping CurveData[]. */
  curveExtrude?: number;
  /** Tip taper ratio (0.02..1) for curveToMesh when sweeping CurveData[]. */
  curveTaper?: number;
  /** Root taper ratio (0.02..1) for curveToMesh when sweeping CurveData[]. */
  curveTaperStart?: number;
  /** Resolution per Bezier span for curveToMesh when sweeping CurveData[]. */
  curveResolution?: number;
  /** Hex color for curvePreview debug viewport overlay. */
  previewColor?: string;
  /** Show anchor points for curvePreview debug overlay. */
  showPreviewPoints?: boolean;
  /** Show Bezier tangent handles for curvePreview debug overlay. */
  showPreviewHandles?: boolean;
  /** Toggle visibility of curvePreview debug overlay without disconnecting wires. */
  previewEnabled?: boolean;
  /** Render curvePreview overlay on top of geometry (X-Ray debug). */
  previewOnTop?: boolean;
  /** Shared UI cascade stack identifier (matches MaterialNode.stackId). */
  stackId?: string;
  /** Shared UI linked-duplicate group identifier (matches MaterialNode.linkGroupId). */
  linkGroupId?: string;
  /** Shared UI linked-duplicate highlight color (matches MaterialNode.linkGroupColor). */
  linkGroupColor?: string;
  /** Optional nested child graph for parented (group) nodes. */
  childNodes?: GeometryNode[];
  childLinks?: GeometryLink[];
}

export interface GeometryLink {
  id: string;
  fromNodeId: string;
  fromSocket: string;
  toNodeId: string;
  toSocket: string;
}

export interface GeometryNodeGraphData {
  nodes: GeometryNode[];
  links: GeometryLink[];
  /** Optional source metadata (e.g. 'tree') for add-on interop. */
  sourceAddonId?: string;
  /** Optional label for display in Data-Blocks. */
  label?: string;
}

export interface SceneCollection {
  id: string;
  name: string;
  visible: boolean;
  collapsed?: boolean;
  parentCollectionId?: string;
  color?: string;
}

export interface ObjectGroup {
  id: string;
  name: string;
  visible: boolean;
  collapsed?: boolean;
  color?: string;
}

export type ObjectKind = 'mesh' | 'empty' | 'curve' | 'curveSkin';
export type EmptyDisplayType = 'axes' | 'diamond' | 'sphere';

export interface EmptyIKLink {
  armatureId: string;
  ikId: string;
  role: 'target' | 'pole';
}

export type CustomPropertyWidget = 'number' | 'slider' | 'color' | 'text' | 'checkbox';
export type DriverTransformChannel = 'locationX' | 'locationY' | 'locationZ' | 'roughness' | 'metalness' | 'opacity' | 'smoothFactor' | 'shrinkwrapOffset' | 'subdivideLevels' | 'visible';
export interface CustomPropertyDriverVariable {
  id: string;
  name: string;
  sourceType: 'sceneProperty' | 'objectChannel';
  sourceId: string;
  channel?: DriverTransformChannel;
}
export interface CustomPropertyDriver {
  enabled: boolean;
  expression: string;
  targetObjectId?: string;
  targetShapeKeyId?: string;
  targetPath?: DriverTransformChannel | 'shapeKeyValue';
  variables?: CustomPropertyDriverVariable[];
}
export interface CustomPropertyDefinition { id: string; name: string; tab: string; section: string; widget: CustomPropertyWidget; value: number | string | boolean; min?: number; max?: number; step?: number; driver?: CustomPropertyDriver; }

export type CurveSkinPrimitiveType = 'cube' | 'cylinder' | 'sphere' | 'capsule' | 'cone' | 'prism';

export interface CurveSkinNode {
  id: string;
  pos: Vec3;
  radius?: number;
  normal?: Vec3;
  corner?: boolean;
}

export type CurveSkinLineMode = 'mesh' | 'bridge';

export interface CurveSkinSegment {
  id: string;
  a: string;
  b: string;
  handleOutA: Vec3;
  handleInB: Vec3;
  brokenA?: boolean;
  brokenB?: boolean;
  /** Mode for this stick segment: 'mesh' (bound primitive) or 'bridge' (procedural connector between 2 end meshes). */
  lineMode?: CurveSkinLineMode;
  /** Intermediate loop cuts across the procedural bridge area (0..12, default 2). */
  bridgeLoopCuts?: number;
  /** Optional SceneObject ID of the primitive mesh (or bridge mesh) currently skinning this segment. */
  attachedObjectId?: string;
  /** Last primitive mesh type placed on this segment. */
  skinPrimitive?: CurveSkinPrimitiveType;
}

export interface CurveSkinData {
  nodes: CurveSkinNode[];
  segments: CurveSkinSegment[];
  resolution: number;
  surfaceOffset?: number;
}

export interface CurveSkinBinding {
  curveSkinId: string;
  segmentId: string;
  /** Segment-local rest mesh normalized so +Y ∈ [-0.5, +0.5] along the segment and X/Z are in radius-relative units. */
  baseMesh: MeshData;
  restLength: number;
  restRadius: number;
  /** When true, smoothly bends vertices along the Bezier curve tangent frame (works with Subdivide). */
  bendToCurve: boolean;
  primitive?: CurveSkinPrimitiveType;
  /** True when this child object is a procedurally generated bridge connecting two end meshes. */
  isBridge?: boolean;
  /** Intermediate loop cuts used to generate this bridge mesh. */
  bridgeLoopCuts?: number;
  /** Source segment IDs bridged at node A and node B. */
  bridgeSourceSegmentIds?: [string, string];
  /** End cap face IDs non-destructively removed from this mesh by connected bridge segments. */
  removedCapFaceIds?: number[];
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
  geometryNodes?: GeometryNode[];
  geometryLinks?: GeometryLink[];
  /** Shared 'geometryNodes' Data-Block ID so Batang & Daun (or instances) update together. */
  geometryNodeBlockId?: string;
  /** Which Group Output socket this object reads from ('primary' = Geometry, 'secondary' = Secondary). */
  geometryOutputRole?: 'primary' | 'secondary';
  opacity?: number;
  alphaMaskDataUrl?: string;
  bumpMapDataUrl?: string;
  bumpScale?: number;
  mirror: MirrorConfig;
  geometryNodesMod?: GeometryNodesModifierConfig;
  subdivide?: SubdivideModifierConfig;
  smoothMod?: SmoothModifierConfig;
  laplacianSmooth?: LaplacianSmoothModifierConfig;
  shrinkwrap?: ShrinkwrapModifierConfig;
  displace?: DisplaceModifierConfig;
  armature?: ArmatureModifierConfig;
  smoothShading: boolean;
  visible: boolean;
  textureDataUrl?: string;
  vertexGroups?: VertexGroup[];
  edgeGroups?: EdgeGroup[];
  faceGroups?: FaceGroup[];
  /** Optional folders organizing this object's Vertex Groups (separate cases such as Modeling vs Rigging). */
  vertexGroupCollections?: VertexGroupCollection[];
  /** Active VertexGroupCollection ID used as the sole basis for editing, locking, and visibility (undefined = Root). */
  activeVertexGroupCollectionId?: string;
  /** Optional parent object ID for scene tree transform & visibility hierarchy. */
  parentId?: string;
  /** Godot-style internal child flag: visible in Scene tree under its parent, blocked from generic viewport selection, editing, and transforms. */
  internal?: boolean;
  /** Optional parent armature ID when this object (e.g. IK Empty) is parented to a bone. */
  parentArmatureId?: string;
  /** Optional parent bone ID within parentArmatureId. */
  parentBoneId?: string;
  /** Optional primary SceneCollection folder ID organizing this object (kept in sync with collectionIds[0]). */
  collectionId?: string;
  /** Optional list of SceneCollection folder IDs when linked to multiple collections (no duplication). */
  collectionIds?: string[];
  /** Opt-in mark: when true, allows this object to be linked into multiple collections via checkboxes. */
  allowMultiCollection?: boolean;
  /** Optional single ObjectGroup ID (strictly one group per object). */
  groupId?: string;
  /** Object kind: 'mesh' (default) or 'empty' (Blender-style transform controller). */
  objectType?: ObjectKind;
  /** Visual helper style when objectType === 'empty'. */
  emptyDisplay?: EmptyDisplayType;
  /** Visual helper radius when objectType === 'empty'. */
  emptySize?: number;
  /** Permanent non-destructive Euler XYZ rotation (radians) around origin. */
  rotation?: Vec3;
  /** Permanent non-destructive per-axis scale around origin. */
  scale?: Vec3;
  /** Euler XYZ rotation (radians) stored on Empty objects. */
  emptyRotation?: Vec3;
  /** Scale stored on Empty objects. */
  emptyScale?: Vec3;
  /** Link metadata when this Empty acts as an IK target or pole controller. */
  ikLink?: EmptyIKLink;
  /** Optional owning add-on ID (e.g. 'tree-generator', 'terrain-editor') for badge & toggle gating. */
  sourceAddonId?: string;
  /** Parametric spline data when objectType === 'curve'. */
  curveData?: CurveData;
  /** Branching Bezier stick-figure skeleton data when objectType === 'curveSkin'. */
  curveSkinData?: CurveSkinData;
  /** Live bone-follow / bend-to-curve binding metadata for internal child meshes generated by curveSkin. */
  curveSkinBinding?: CurveSkinBinding;
  /** Non-destructive Curve Modifier config for deforming a mesh along a Curve object. */
  curveMod?: CurveModifierConfig;
  customProperties?: CustomPropertyDefinition[];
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

export interface PieToolSettings {
  /** Number of intermediate radial edges created between start and end of the pie sweep. */
  innerEdges: number;
  /** When true, keeps subdivision edges only on the pie side walls (no cross-edges on top/bottom arc). */
  sideEdgesOnly: boolean;
  /** Optional 6-sided guide curves to constrain/scale the pie sweep rings. */
  curveBounds?: {
    enabled: boolean;
    mirror: boolean;
    posX: string | null;
    negX: string | null;
    posY: string | null;
    negY: string | null;
    posZ: string | null;
    negZ: string | null;
  };
}

export interface ActivePieSession {
  objectId: string;
  baseMesh: MeshData;
  faceId: number;
  hingeIndex: number;
  pivot: Vec3;
  axis: Vec3;
  hingeA: Vec3;
  hingeB: Vec3;
  faceCenter: Vec3;
  faceNormal: Vec3;
  faceTangent: Vec3;
  faceBitangent: Vec3;
  activeAxisMode: 'x' | 'y';
  signedAngleDeg: number;
  /** Always >= 0 outward opening angle magnitude in degrees. */
  angleDeg: number;
  innerEdges: number;
  sideEdgesOnly: boolean;
}

