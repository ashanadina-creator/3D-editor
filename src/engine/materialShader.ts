import * as THREE from 'three';
import {
  ColorRampStop,
  MappingVectorType,
  MaterialLink,
  MaterialNode,
  MixBlendMode,
  SceneObject,
  WaveDirection,
} from './types';

const PROCEDURAL_TYPES = new Set([
  'geometry',
  'mapRange',
  'noiseTexture',
  'waveTexture',
  'colorRamp',
  'mixColor',
]);

const MAX_TEXTURE_SLOTS = 4;

export interface CompiledMaterialShader {
  active: boolean;
  cacheKey: string;
  vertexPars: string;
  vertexMain: string;
  fragmentPars: string;
  fragmentColorBody: string;
  uniforms: Record<string, { value: unknown }>;
  textureSlots: { uniformName: string; dataUrl: string }[];
}

export function hasProceduralMaterialGraph(object: SceneObject): boolean {
  const nodes = object.materialNodes;
  if (!nodes || nodes.length === 0) return false;
  return nodes.some((n) => PROCEDURAL_TYPES.has(n.type));
}

function mixModeInt(mode: MixBlendMode | undefined): number {
  if (mode === 'multiply') return 1;
  if (mode === 'add') return 2;
  if (mode === 'overlay') return 3;
  return 0;
}

function mappingModeInt(mode: MappingVectorType | undefined): number {
  if (mode === 'texture') return 1;
  if (mode === 'vector') return 2;
  return 0;
}

function waveDirInt(dir: WaveDirection | undefined): number {
  if (dir === 'x') return 1;
  if (dir === 'z') return 2;
  if (dir === 'diagonal') return 3;
  return 0;
}

function normalizeStops(stops: ColorRampStop[] | undefined): ColorRampStop[] {
  if (!stops || stops.length === 0) {
    return [
      { pos: 0, color: '#2d3748' },
      { pos: 1, color: '#e2e8f0' },
    ];
  }
  const sorted = stops
    .map((s) => ({
      pos: Math.max(0, Math.min(1, Number.isFinite(s.pos) ? s.pos : 0)),
      color: typeof s.color === 'string' && s.color ? s.color : '#cbd5e1',
    }))
    .sort((a, b) => a.pos - b.pos)
    .slice(0, 6);
  if (sorted.length === 1) {
    return [sorted[0], { pos: 1, color: sorted[0].color }];
  }
  return sorted;
}

function computeMeshBounds(object: SceneObject): { min: THREE.Vector3; max: THREE.Vector3 } {
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (const v of object.mesh.vertices) {
    const [x, y, z] = v.pos;
    if (x < min.x) min.x = x;
    if (y < min.y) min.y = y;
    if (z < min.z) min.z = z;
    if (x > max.x) max.x = x;
    if (y > max.y) max.y = y;
    if (z > max.z) max.z = z;
  }
  if (!Number.isFinite(min.x)) {
    min.set(-1, -1, -1);
    max.set(1, 1, 1);
  }
  // Guard against degenerate zero-height planes
  if (max.x - min.x < 1e-4) max.x = min.x + 1e-4;
  if (max.y - min.y < 1e-4) max.y = min.y + 1e-4;
  if (max.z - min.z < 1e-4) max.z = min.z + 1e-4;
  return { min, max };
}

const VERTEX_PARS = `
attribute vec3 aAttr;
varying vec3 vMatObjPos;
varying vec3 vMatObjNormal;
varying vec3 vMatAttr;
varying vec2 vMatUv;
`;

const VERTEX_MAIN = `
vMatObjPos = position;
vMatObjNormal = normalize(normal);
vMatAttr = aAttr;
vMatUv = uv;
`;

const FRAGMENT_HELPERS = `
uniform vec3 uMatBoundsMin;
uniform vec3 uMatBoundsMax;
varying vec3 vMatObjPos;
varying vec3 vMatObjNormal;
varying vec3 vMatAttr;
varying vec2 vMatUv;

float matHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float matNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = matHash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = matHash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = matHash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = matHash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = matHash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = matHash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = matHash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = matHash31(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float matFbm3(vec3 p, float detail) {
  float sum = 0.0;
  float amp = 0.5;
  float freq = 1.0;
  float norm = 0.0;
  for (int i = 0; i < 4; i++) {
    if (float(i) < detail) {
      sum += matNoise3(p * freq) * amp;
      norm += amp;
      freq *= 2.03;
      amp *= 0.5;
    }
  }
  return norm > 0.0 ? sum / norm : 0.0;
}

vec3 matMapVec(vec3 v, vec3 loc, float rotZ, vec3 scl, int mode) {
  vec3 safeScl = vec3(
    abs(scl.x) < 0.0001 ? 0.0001 : scl.x,
    abs(scl.y) < 0.0001 ? 0.0001 : scl.y,
    abs(scl.z) < 0.0001 ? 0.0001 : scl.z
  );
  if (mode == 1) {
    vec3 p = v - loc;
    float c = cos(-rotZ);
    float s = sin(-rotZ);
    p.xy = mat2(c, -s, s, c) * p.xy;
    return p / safeScl;
  }
  if (mode == 2) {
    vec3 p = v * safeScl;
    float c = cos(rotZ);
    float s = sin(rotZ);
    p.xy = mat2(c, -s, s, c) * p.xy;
    return p;
  }
  vec3 p = v * safeScl;
  float c = cos(rotZ);
  float s = sin(rotZ);
  p.xy = mat2(c, -s, s, c) * p.xy;
  return p + loc;
}

vec3 matMixRgb(vec3 a, vec3 b, float t, int mode) {
  float k = clamp(t, 0.0, 1.0);
  if (mode == 1) return mix(a, a * b, k);
  if (mode == 2) return mix(a, a + b, k);
  if (mode == 3) {
    vec3 ov = vec3(
      a.r < 0.5 ? 2.0 * a.r * b.r : 1.0 - 2.0 * (1.0 - a.r) * (1.0 - b.r),
      a.g < 0.5 ? 2.0 * a.g * b.g : 1.0 - 2.0 * (1.0 - a.g) * (1.0 - b.g),
      a.b < 0.5 ? 2.0 * a.b * b.b : 1.0 - 2.0 * (1.0 - a.b) * (1.0 - b.b)
    );
    return mix(a, ov, k);
  }
  return mix(a, b, k);
}

vec3 matSampleTriplanar(sampler2D tex, vec3 p, vec3 n) {
  vec3 an = abs(n);
  vec3 w = an * an;
  w = w * w;
  w /= max(w.x + w.y + w.z, 0.0001);
  vec3 cx = texture2D(tex, fract(p.zy)).rgb;
  vec3 cy = texture2D(tex, fract(p.xz)).rgb;
  vec3 cz = texture2D(tex, fract(p.xy)).rgb;
  return cx * w.x + cy * w.y + cz * w.z;
}
`;

function inactiveShader(): CompiledMaterialShader {
  return {
    active: false,
    cacheKey: 'none',
    vertexPars: '',
    vertexMain: '',
    fragmentPars: '',
    fragmentColorBody: '',
    uniforms: {},
    textureSlots: [],
  };
}

/**
 * Compiles a Blender-style Material Node Graph into a Three.js `onBeforeCompile` shader patch.
 * Returns `active: false` when the graph only uses simple solid color / single image texture.
 */
export function compileMaterialNodeShader(object: SceneObject): CompiledMaterialShader {
  if (!hasProceduralMaterialGraph(object)) return inactiveShader();
  const nodes = object.materialNodes ?? [];
  const links = object.materialLinks ?? [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const nodeIndexById = new Map(nodes.map((n, i) => [n.id, i]));

  const outputNode = nodes.find((n) => n.type === 'output');
  const surfaceLink = outputNode
    ? links.find((l) => l.toNodeId === outputNode.id && l.toSocket === 'surface')
    : undefined;
  const linkedShader = surfaceLink ? byId.get(surfaceLink.fromNodeId) : undefined;
  const shader =
    linkedShader && (linkedShader.type === 'principled' || linkedShader.type === 'diffuse')
      ? linkedShader
      : nodes.find((n) => n.type === 'principled' || n.type === 'diffuse');
  if (!shader) return inactiveShader();

  const colorSocket = shader.type === 'principled' ? 'baseColor' : 'color';
  const baseLink = links.find((l) => l.toNodeId === shader.id && l.toSocket === colorSocket);
  if (!baseLink) return inactiveShader();

  const bounds = computeMeshBounds(object);
  const uniforms: Record<string, { value: unknown }> = {
    uMatBoundsMin: { value: bounds.min },
    uMatBoundsMax: { value: bounds.max },
  };
  const textureSlots: { uniformName: string; dataUrl: string }[] = [];
  const texUniformByUrl = new Map<string, string>();
  const fragDecls: string[] = [];
  const statements: string[] = [];
  const cache = new Map<string, string>();
  const activeStack = new Set<string>();
  const topologySig: string[] = [];
  let varCounter = 0;

  const getUniformName = (prefix: string, node: MaterialNode, suffix = '') => {
    const idx = nodeIndexById.get(node.id) ?? 0;
    return `uMat_${prefix}_${idx}${suffix}`;
  };

  const registerFloat = (name: string, val: number) => {
    if (!uniforms[name]) {
      uniforms[name] = { value: Number.isFinite(val) ? val : 0 };
      fragDecls.push(`uniform float ${name};`);
    }
    return name;
  };

  const registerColor = (name: string, hex: string) => {
    if (!uniforms[name]) {
      uniforms[name] = { value: new THREE.Color(hex || '#cbd5e1') };
      fragDecls.push(`uniform vec3 ${name};`);
    }
    return name;
  };

  const registerVec3 = (name: string, v: [number, number, number]) => {
    if (!uniforms[name]) {
      uniforms[name] = {
        value: new THREE.Vector3(
          Number.isFinite(v[0]) ? v[0] : 0,
          Number.isFinite(v[1]) ? v[1] : 0,
          Number.isFinite(v[2]) ? v[2] : 0
        ),
      };
      fragDecls.push(`uniform vec3 ${name};`);
    }
    return name;
  };

  const registerTexture = (dataUrl: string): string | null => {
    const existing = texUniformByUrl.get(dataUrl);
    if (existing) return existing;
    if (textureSlots.length >= MAX_TEXTURE_SLOTS) return null;
    const name = `uMatTex_${textureSlots.length}`;
    texUniformByUrl.set(dataUrl, name);
    textureSlots.push({ uniformName: name, dataUrl });
    uniforms[name] = { value: null };
    fragDecls.push(`uniform sampler2D ${name};`);
    return name;
  };

  const findLink = (nodeId: string, socket: string) =>
    links.find((l) => l.toNodeId === nodeId && l.toSocket === socket);

  const emitVar = (glslType: 'float' | 'vec3', expr: string): string => {
    const name = `_mv${varCounter++}`;
    statements.push(`${glslType} ${name} = ${expr};`);
    return name;
  };

  // Determines whether a vector chain originates from object/world position (use triplanar) or UV
  const resolveVectorSourceKind = (
    startNodeId: string,
    startSocket: string,
    depth = 0
  ): 'uv' | 'triplanar' | 'generated' | 'normal' | 'spherical' => {
    if (depth > 8) return 'uv';
    const link = findLink(startNodeId, startSocket);
    if (!link) return 'uv';
    const src = byId.get(link.fromNodeId);
    if (!src) return 'uv';
    if (src.type === 'textureCoordinate') {
      if (link.fromSocket === 'object') return 'triplanar';
      if (link.fromSocket === 'generated') return 'generated';
      if (link.fromSocket === 'normal') return 'normal';
      if (link.fromSocket === 'spherical') return 'spherical';
      return 'uv';
    }
    if (src.type === 'geometry') {
      if (link.fromSocket === 'position') return 'triplanar';
      if (link.fromSocket === 'normal') return 'normal';
      return 'triplanar';
    }
    if (src.type === 'mapping') {
      return resolveVectorSourceKind(src.id, 'vector', depth + 1);
    }
    return 'uv';
  };

  const evalVector = (nodeId: string, socket: string, fallbackExpr: string): string => {
    const link = findLink(nodeId, socket);
    if (!link) return fallbackExpr;
    return compileNodeSocket(link.fromNodeId, link.fromSocket, 'vec3') ?? fallbackExpr;
  };

  const evalFloat = (nodeId: string, socket: string, fallbackExpr: string): string => {
    const link = findLink(nodeId, socket);
    if (!link) return fallbackExpr;
    return compileNodeSocket(link.fromNodeId, link.fromSocket, 'float') ?? fallbackExpr;
  };

  const evalColor = (nodeId: string, socket: string, fallbackExpr: string): string => {
    const link = findLink(nodeId, socket);
    if (!link) return fallbackExpr;
    return compileNodeSocket(link.fromNodeId, link.fromSocket, 'vec3') ?? fallbackExpr;
  };

  const compileNodeSocket = (
    nodeId: string,
    socket: string,
    expected: 'float' | 'vec3'
  ): string | null => {
    const node = byId.get(nodeId);
    if (!node) return null;
    const key = `${nodeId}::${socket}::${expected}`;
    const cached = cache.get(key);
    if (cached) return cached;
    if (activeStack.has(key)) return null;
    activeStack.add(key);

    topologySig.push(`${nodeIndexById.get(nodeId)}:${node.type}:${socket}:${expected}`);

    let result: string | null = null;

    if (node.type === 'solidColor') {
      const c = registerColor(getUniformName('c', node), node.color ?? '#cbd5e1');
      result = expected === 'vec3' ? c : emitVar('float', `dot(${c}, vec3(0.299, 0.587, 0.114))`);
    } else if (node.type === 'value') {
      const f = registerFloat(getUniformName('v', node), node.value ?? 0.5);
      result = expected === 'float' ? f : emitVar('vec3', `vec3(${f})`);
    } else if (node.type === 'geometry') {
      if (socket === 'slope') {
        result = emitVar('float', 'acos(clamp(abs(normalize(vMatObjNormal).y), 0.0, 1.0)) * 57.29578');
      } else if (socket === 'slopeFactor') {
        result = emitVar('float', '1.0 - clamp(abs(normalize(vMatObjNormal).y), 0.0, 1.0)');
      } else if (socket === 'height') {
        result = emitVar('float', 'clamp((vMatObjPos.y - uMatBoundsMin.y) / max(uMatBoundsMax.y - uMatBoundsMin.y, 0.0001), 0.0, 1.0)');
      } else if (socket === 'worldY') {
        result = emitVar('float', 'vMatObjPos.y');
      } else if (socket === 'path') {
        result = emitVar('float', 'clamp(vMatAttr.x, 0.0, 1.0)');
      } else if (socket === 'river') {
        result = emitVar('float', 'clamp(vMatAttr.y, 0.0, 1.0)');
      } else if (socket === 'cavity') {
        result = emitVar('float', 'clamp(vMatAttr.z, 0.0, 1.0)');
      } else if (socket === 'normal') {
        const n = emitVar('vec3', 'normalize(vMatObjNormal) * 0.5 + 0.5');
        result = expected === 'vec3' ? n : emitVar('float', `${n}.y`);
      } else {
        // position
        const p = emitVar('vec3', 'vMatObjPos');
        result = expected === 'vec3' ? p : emitVar('float', `${p}.y`);
      }
      if (expected === 'vec3' && socket !== 'normal' && socket !== 'position') {
        result = emitVar('vec3', `vec3(${result})`);
      }
    } else if (node.type === 'textureCoordinate') {
      let expr = 'vec3(vMatUv, 0.0)';
      if (socket === 'generated') {
        expr = '((vMatObjPos - uMatBoundsMin) / max(uMatBoundsMax - uMatBoundsMin, vec3(0.0001)))';
      } else if (socket === 'object') {
        expr = 'vMatObjPos';
      } else if (socket === 'normal') {
        expr = 'normalize(vMatObjNormal) * 0.5 + 0.5';
      } else if (socket === 'spherical') {
        expr = 'vec3(atan(vMatObjPos.z, vMatObjPos.x) * 0.159155 + 0.5, asin(clamp(normalize(vMatObjPos).y, -1.0, 1.0)) * 0.31831 + 0.5, 0.0)';
      }
      result = expected === 'vec3' ? emitVar('vec3', expr) : emitVar('float', `(${expr}).x`);
    } else if (node.type === 'mapping') {
      const vecIn = evalVector(node.id, 'vector', 'vec3(vMatUv, 0.0)');
      const loc = registerVec3(getUniformName('ml', node), node.location ?? [0, 0, 0]);
      const rotZ = registerFloat(getUniformName('mr', node), THREE.MathUtils.degToRad((node.rotation ?? [0, 0, 0])[2] ?? 0));
      const scl = registerVec3(getUniformName('ms', node), node.scale ?? [1, 1, 1]);
      const mode = mappingModeInt(node.mappingType);
      topologySig.push(`mm:${mode}`);
      const mapped = emitVar('vec3', `matMapVec(${vecIn}, ${loc}, ${rotZ}, ${scl}, ${mode})`);
      result = expected === 'vec3' ? mapped : emitVar('float', `${mapped}.x`);
    } else if (node.type === 'imageTexture') {
      const texName = node.imageDataUrl ? registerTexture(node.imageDataUrl) : null;
      if (!texName) {
        result = expected === 'vec3' ? 'vec3(0.75)' : '1.0';
      } else {
        const srcKind = resolveVectorSourceKind(node.id, 'vector');
        topologySig.push(`tk:${srcKind}`);
        const defaultVec = srcKind === 'triplanar' ? 'vMatObjPos' : 'vec3(vMatUv, 0.0)';
        const vecExpr = evalVector(node.id, 'vector', defaultVec);
        const col =
          srcKind === 'triplanar'
            ? emitVar('vec3', `matSampleTriplanar(${texName}, ${vecExpr}, normalize(vMatObjNormal))`)
            : emitVar('vec3', `texture2D(${texName}, fract(${vecExpr}.xy)).rgb`);
        if (socket === 'alpha') {
          result = emitVar('float', `texture2D(${texName}, fract(${vecExpr}.xy)).a`);
        } else {
          result = expected === 'vec3' ? col : emitVar('float', `dot(${col}, vec3(0.299, 0.587, 0.114))`);
        }
      }
    } else if (node.type === 'noiseTexture') {
      const p = evalVector(node.id, 'vector', 'vMatObjPos');
      const scl = registerFloat(getUniformName('ns', node), node.scaleValue ?? 8);
      const det = registerFloat(getUniformName('nd', node), Math.max(1, Math.min(4, node.detail ?? 3)));
      const fac = emitVar('float', `matFbm3(${p} * ${scl}, ${det})`);
      result = expected === 'float' ? fac : emitVar('vec3', `vec3(${fac})`);
    } else if (node.type === 'waveTexture') {
      const vecKind = resolveVectorSourceKind(node.id, 'vector');
      const p = evalVector(node.id, 'vector', 'vMatObjPos');
      const scl = registerFloat(getUniformName('ws', node), node.scaleValue ?? 12);
      const dist = registerFloat(getUniformName('wd', node), node.distortion ?? 2.4);
      const dir = waveDirInt(node.waveDirection);
      const wrapCyl = vecKind === 'uv' && dir === 1;
      topologySig.push(`wd:${dir}:${wrapCyl ? 'c' : 'p'}`);
      const axisExpr =
        dir === 1 ? `${p}.x` : dir === 2 ? `${p}.z` : dir === 3 ? `(${p}.x + ${p}.y + ${p}.z) * 0.57` : `${p}.y`;
      // When wrapping UVs around a cylindrical branch (u in 0..1), sample noise on a circle
      // in (cos, sin) so the bark distortion matches seamlessly at the u=0 / u=1 seam.
      const noisePos = wrapCyl
        ? `vec3(cos(${p}.x * 6.2831853) * 0.85, sin(${p}.x * 6.2831853) * 0.85, ${p}.y * 1.45)`
        : `${p} * 2.1`;
      const fac = emitVar(
        'float',
        `sin(${axisExpr} * ${scl} + matFbm3(${noisePos}, 2.0) * ${dist}) * 0.5 + 0.5`
      );
      result = expected === 'float' ? fac : emitVar('vec3', `vec3(${fac})`);
    } else if (node.type === 'mapRange') {
      const val = evalFloat(node.id, 'value', '0.5');
      const fMin = registerFloat(getUniformName('f0', node), node.fromMin ?? 0);
      const fMax = registerFloat(getUniformName('f1', node), node.fromMax ?? 1);
      const tMin = registerFloat(getUniformName('t0', node), node.toMin ?? 0);
      const tMax = registerFloat(getUniformName('t1', node), node.toMax ?? 1);
      const smooth = (node.interpolation ?? 'smooth') === 'smooth';
      const doClamp = node.clamp !== false;
      topologySig.push(`mr:${smooth ? 1 : 0}:${doClamp ? 1 : 0}`);
      const rawT = `(${val} - ${fMin}) / (abs(${fMax} - ${fMin}) < 0.0001 ? 0.0001 : (${fMax} - ${fMin}))`;
      const normT = doClamp
        ? emitVar('float', smooth ? `smoothstep(0.0, 1.0, ${rawT})` : `clamp(${rawT}, 0.0, 1.0)`)
        : emitVar('float', rawT);
      const out = emitVar('float', `mix(${tMin}, ${tMax}, ${normT})`);
      result = expected === 'float' ? out : emitVar('vec3', `vec3(${out})`);
    } else if (node.type === 'math') {
      const a = evalFloat(node.id, 'valueA', '0.0');
      const b = evalFloat(node.id, 'valueB', '1.0');
      const op = node.operation ?? 'multiply';
      topologySig.push(`op:${op}`);
      const expr =
        op === 'add'
          ? `${a} + ${b}`
          : op === 'subtract'
          ? `${a} - ${b}`
          : op === 'divide'
          ? `abs(${b}) < 0.0001 ? 0.0 : (${a} / ${b})`
          : `${a} * ${b}`;
      const out = emitVar('float', expr);
      result = expected === 'float' ? out : emitVar('vec3', `vec3(${out})`);
    } else if (node.type === 'colorRamp') {
      const fac = evalFloat(node.id, 'fac', '0.5');
      const stops = normalizeStops(node.rampStops);
      topologySig.push(`cr:${stops.length}`);
      const clamped = emitVar('float', `clamp(${fac}, 0.0, 1.0)`);
      const firstC = registerColor(getUniformName('rc', node, '_0'), stops[0].color);
      const rampVar = `_mv${varCounter++}`;
      statements.push(`vec3 ${rampVar} = ${firstC};`);
      for (let i = 1; i < stops.length; i++) {
        const p0 = registerFloat(getUniformName('rp', node, `_${i - 1}`), stops[i - 1].pos);
        const p1 = registerFloat(getUniformName('rp', node, `_${i}`), stops[i].pos);
        const c1 = registerColor(getUniformName('rc', node, `_${i}`), stops[i].color);
        statements.push(
          `${rampVar} = mix(${rampVar}, ${c1}, clamp((${clamped} - ${p0}) / max(${p1} - ${p0}, 0.0001), 0.0, 1.0));`
        );
      }
      result = expected === 'vec3' ? rampVar : emitVar('float', `dot(${rampVar}, vec3(0.299, 0.587, 0.114))`);
    } else if (node.type === 'mixColor') {
      const facFallback = registerFloat(getUniformName('mf', node), node.factor ?? 0.5);
      const colAFallback = registerColor(getUniformName('ma', node), node.colorA ?? '#72ad44');
      const colBFallback = registerColor(getUniformName('mb', node), node.colorB ?? '#c4a47b');
      const fac = evalFloat(node.id, 'fac', facFallback);
      const a = evalColor(node.id, 'colorA', colAFallback);
      const b = evalColor(node.id, 'colorB', colBFallback);
      const mode = mixModeInt(node.blendMode);
      topologySig.push(`mx:${mode}`);
      const out = emitVar('vec3', `matMixRgb(${a}, ${b}, ${fac}, ${mode})`);
      result = expected === 'vec3' ? out : emitVar('float', `dot(${out}, vec3(0.299, 0.587, 0.114))`);
    }

    activeStack.delete(key);
    if (result) cache.set(key, result);
    return result;
  };

  const finalColorVar = compileNodeSocket(baseLink.fromNodeId, baseLink.fromSocket, 'vec3');
  if (!finalColorVar) return inactiveShader();

  const cacheKey = `matnode_${topologySig.join('|')}`;
  const fragmentPars = `${FRAGMENT_HELPERS}\n${fragDecls.join('\n')}`;
  const fragmentColorBody = `${statements.join('\n')}\ndiffuseColor.rgb = clamp(${finalColorVar}, vec3(0.0), vec3(1.0));`;

  return {
    active: true,
    cacheKey,
    vertexPars: VERTEX_PARS,
    vertexMain: VERTEX_MAIN,
    fragmentPars,
    fragmentColorBody,
    uniforms,
    textureSlots,
  };
}
