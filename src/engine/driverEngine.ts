import type { CustomPropertyDefinition, DriverTransformChannel, SceneObject } from './types';

export interface DriverEvaluationContext {
  timeSec?: number;
  fps?: number;
  objectOverrides?: Record<string, Partial<Record<DriverTransformChannel, number>>>;
}

const fns: Record<string, (...args: number[]) => number> = {
  abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, min: Math.min, max: Math.max,
  pow: Math.pow, clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)),
};
type Token = { kind: string; value: string };
function lex(source: string): Token[] {
  const out: Token[] = []; let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    const ws = rest.match(/^\s+/); if (ws) { i += ws[0].length; continue; }
    const num = rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i);
    if (num) { out.push({ kind: 'number', value: num[0] }); i += num[0].length; continue; }
    const name = rest.match(/^[a-zA-Z_][a-zA-Z0-9_]*/);
    if (name) { out.push({ kind: 'name', value: name[0] }); i += name[0].length; continue; }
    const op = rest.match(/^[+\-*/%^(),]/);
    if (!op) throw new Error('Unexpected character at position ' + (i + 1));
    out.push({ kind: 'op', value: op[0] }); i++;
  }
  out.push({ kind: 'eof', value: '' }); return out;
}
export function evaluateDriverExpression(source: string, vars: Record<string, number>): number {
  const ts = lex(source); let i = 0;
  const peek = () => ts[i]; const take = () => ts[i++];
  const precedence: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3 };
  const parse = (min: number): number => {
    const token = take(); let left: number;
    if (token.kind === 'number') left = Number(token.value);
    else if (token.value === '+' || token.value === '-') { left = parse(4); if (token.value === '-') left = -left; }
    else if (token.value === '(') { left = parse(0); if (take().value !== ')') throw new Error('Expected closing parenthesis'); }
    else if (token.kind === 'name') {
      if (peek().value === '(') {
        take(); const args: number[] = [];
        if (peek().value !== ')') { do { args.push(parse(0)); if (peek().value !== ',') break; take(); } while (true); }
        if (take().value !== ')') throw new Error('Expected closing parenthesis');
        const fn = fns[token.value]; if (!fn) throw new Error('Unknown function: ' + token.value);
        left = fn(...args);
      } else if (token.value === 'pi') left = Math.PI;
      else if (token.value === 'e') left = Math.E;
      else if (Number.isFinite(vars[token.value])) left = vars[token.value];
      else throw new Error('Unknown numeric variable: ' + token.value);
    } else throw new Error('Expected a number, variable, or function');
    while (peek().kind === 'op' && (precedence[peek().value] ?? -1) >= min) {
      const op = take().value; const p = precedence[op]; const right = parse(p + (op === '^' ? 0 : 1));
      if (op === '+') left += right; else if (op === '-') left -= right;
      else if (op === '*') left *= right; else if (op === '/') { if (!right) throw new Error('Division by zero'); left /= right; }
      else if (op === '%') { if (!right) throw new Error('Division by zero'); left %= right; } else left = Math.pow(left, right);
    }
    return left;
  };
  const result = parse(0); if (peek().kind !== 'eof') throw new Error('Unexpected token: ' + peek().value);
  if (!Number.isFinite(result)) throw new Error('Driver result is not finite'); return result;
}
export function evaluateCustomPropertyDrivers(
  properties: CustomPropertyDefinition[],
  animatedValues: Record<string, number> = {},
  objects: SceneObject[] = [],
  context?: DriverEvaluationContext,
) {
  const byId = new Map(properties.map(p => [p.id, p]));
  const nameCounts = new Map<string, number>();
  properties.forEach((property) => nameCounts.set(property.name, (nameCounts.get(property.name) ?? 0) + 1));
  const byUniqueName = new Map(properties.filter((property) => nameCounts.get(property.name) === 1).map((property) => [property.name, property]));
  const objectById = new Map(objects.map(object => [object.id, object]));
  const values = new Map<string, number>();
  const errors = new Map<string, string>();
  const visiting = new Set<string>();
  const resolveObjectChannel = (object: SceneObject, channel: DriverTransformChannel | undefined): number | undefined => {
    if (!channel) return undefined;
    const override = context?.objectOverrides?.[object.id]?.[channel];
    if (typeof override === 'number' && Number.isFinite(override)) return override;
    if (channel === 'locationX') return object.origin?.[0] ?? 0;
    if (channel === 'locationY') return object.origin?.[1] ?? 0;
    if (channel === 'locationZ') return object.origin?.[2] ?? 0;
    if (channel === 'roughness') return object.roughness;
    if (channel === 'metalness') return object.metalness;
    if (channel === 'opacity') return object.opacity ?? 1;
    if (channel === 'visible') return object.visible ? 1 : 0;
    if (channel === 'smoothFactor') return object.smoothMod?.factor ?? 0;
    if (channel === 'shrinkwrapOffset') return object.shrinkwrap?.offset ?? 0;
    if (channel === 'subdivideLevels') return object.subdivide?.levels ?? 1;
    return undefined;
  };
  const resolve = (id: string): number => {
    if (values.has(id)) return values.get(id)!;
    const p = byId.get(id);
    if (!p || (typeof p.value !== 'number' && !Number.isFinite(animatedValues[id]))) throw new Error('Missing numeric source property');
    if (visiting.has(id)) throw new Error('Circular driver dependency detected');
    visiting.add(id);
    let result = Number.isFinite(animatedValues[id]) ? animatedValues[id] : p.value as number;
    if (p.driver?.enabled) {
      const vars: Record<string, number> = {};
      if (typeof context?.timeSec === 'number' && Number.isFinite(context.timeSec)) {
        vars.time = context.timeSec;
        vars.frame = context.timeSec * (context.fps ?? 30);
      }
      for (const variable of p.driver.variables ?? []) {
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(variable.name)) throw new Error('Invalid variable name: ' + variable.name);
        if (variable.sourceType === 'sceneProperty') {
          const source = byId.get(variable.sourceId);
          if (!source) throw new Error('Missing source property for variable ' + variable.name);
          if (typeof source.value !== 'number' && !Number.isFinite(animatedValues[source.id])) throw new Error('Variable ' + variable.name + ' must reference a numeric property');
          vars[variable.name] = resolve(source.id);
        } else {
          const object = objectById.get(variable.sourceId);
          if (!object) throw new Error('Missing source object for variable ' + variable.name);
          const value = resolveObjectChannel(object, variable.channel);
          if (!Number.isFinite(value)) throw new Error('Invalid object channel for variable ' + variable.name);
          vars[variable.name] = value!;
        }
      }
      // Legacy Stage 5B expressions keep working without explicit variable records.
      const identifiers = p.driver.expression.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) ?? [];
      for (const identifier of identifiers) {
        if (Object.prototype.hasOwnProperty.call(vars, identifier) || identifier in fns || identifier === 'pi' || identifier === 'e') continue;
        const source = byId.get(identifier) ?? byUniqueName.get(identifier);
        if (source && (typeof source.value === 'number' || Number.isFinite(animatedValues[source.id]))) vars[identifier] = resolve(source.id);
      }
      result = evaluateDriverExpression(p.driver.expression, vars);
    }
    visiting.delete(id);
    values.set(id, result);
    return result;
  };
  properties.forEach(p => {
    if (typeof p.value === 'number') {
      try { resolve(p.id); }
      catch (e) { errors.set(p.id, e instanceof Error ? e.message : 'Driver error'); visiting.clear(); }
    }
  });
  return { values, errors };
}


export interface DriverDependencyNode {
  propertyId: string;
  propertyName: string;
  dependencies: Array<{ propertyId: string; propertyName: string; variableName: string }>;
  enabled: boolean;
}

/**
 * Describes the directed dependency graph between driven Scene Custom Properties.
 * Edges point from a driver to the properties it reads, making evaluation order
 * and accidental self/cyclic references visible to the editor.
 */
export function buildDriverDependencyGraph(properties: CustomPropertyDefinition[]): DriverDependencyNode[] {
  const byId = new Map(properties.map(property => [property.id, property]));
  const nameCounts = new Map<string, number>();
  properties.forEach(property => nameCounts.set(property.name, (nameCounts.get(property.name) ?? 0) + 1));
  const byUniqueName = new Map(properties.filter(property => nameCounts.get(property.name) === 1).map(property => [property.name, property]));
  return properties.filter(property => property.driver?.enabled).map(property => {
    const dependencies = new Map<string, { propertyId: string; propertyName: string; variableName: string }>();
    for (const variable of property.driver?.variables ?? []) {
      if (variable.sourceType !== 'sceneProperty') continue;
      const source = byId.get(variable.sourceId);
      if (source) dependencies.set(source.id, { propertyId: source.id, propertyName: source.name, variableName: variable.name });
    }
    const identifiers = property.driver?.expression.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) ?? [];
    for (const identifier of identifiers) {
      if (identifier in fns || identifier === 'pi' || identifier === 'e') continue;
      const source = byId.get(identifier) ?? byUniqueName.get(identifier);
      if (source) dependencies.set(source.id, { propertyId: source.id, propertyName: source.name, variableName: identifier });
    }
    return {
      propertyId: property.id,
      propertyName: property.name,
      dependencies: [...dependencies.values()],
      enabled: true,
    };
  });
}

/** Returns property IDs that participate in a cycle in the current driver graph. */
export function findDriverDependencyCycles(graph: DriverDependencyNode[]): Set<string> {
  const nodes = new Map(graph.map(node => [node.propertyId, node]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const cyclic = new Set<string>();
  const stack: string[] = [];
  const visit = (id: string) => {
    if (visiting.has(id)) {
      const start = stack.lastIndexOf(id);
      stack.slice(Math.max(0, start)).forEach(value => cyclic.add(value));
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id); stack.push(id);
    (nodes.get(id)?.dependencies ?? []).forEach(dependency => { if (nodes.has(dependency.propertyId)) visit(dependency.propertyId); });
    stack.pop(); visiting.delete(id); visited.add(id);
  };
  nodes.forEach((_node, id) => visit(id));
  return cyclic;
}
