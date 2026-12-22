import type { CustomPropertyDefinition, SceneObject } from './types';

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
) {
  const byId = new Map(properties.map(p => [p.id, p]));
  const nameCounts = new Map<string, number>();
  properties.forEach((property) => nameCounts.set(property.name, (nameCounts.get(property.name) ?? 0) + 1));
  const byUniqueName = new Map(properties.filter((property) => nameCounts.get(property.name) === 1).map((property) => [property.name, property]));
  const objectById = new Map(objects.map(object => [object.id, object]));
  const values = new Map<string, number>();
  const errors = new Map<string, string>();
  const visiting = new Set<string>();
  const resolve = (id: string): number => {
    if (values.has(id)) return values.get(id)!;
    const p = byId.get(id);
    if (!p || (typeof p.value !== 'number' && !Number.isFinite(animatedValues[id]))) throw new Error('Missing numeric source property');
    if (visiting.has(id)) throw new Error('Circular driver dependency detected');
    visiting.add(id);
    let result = Number.isFinite(animatedValues[id]) ? animatedValues[id] : p.value as number;
    if (p.driver?.enabled) {
      const vars: Record<string, number> = {};
      for (const variable of p.driver.variables ?? []) {
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(variable.name)) throw new Error('Invalid variable name: ' + variable.name);
        if (Object.prototype.hasOwnProperty.call(vars, variable.name)) throw new Error('Duplicate variable name: ' + variable.name);
        if (variable.sourceType === 'sceneProperty') {
          const source = byId.get(variable.sourceId);
          if (!source) throw new Error('Missing source property for variable ' + variable.name);
          if (typeof source.value !== 'number' && !Number.isFinite(animatedValues[source.id])) throw new Error('Variable ' + variable.name + ' must reference a numeric property');
          vars[variable.name] = resolve(source.id);
        } else {
          const object = objectById.get(variable.sourceId);
          if (!object) throw new Error('Missing source object for variable ' + variable.name);
          const channel = variable.channel;
          let value: number | undefined;
          if (channel === 'locationX') value = object.origin?.[0] ?? 0;
          else if (channel === 'locationY') value = object.origin?.[1] ?? 0;
          else if (channel === 'locationZ') value = object.origin?.[2] ?? 0;
          else if (channel === 'roughness') value = object.roughness;
          else if (channel === 'metalness') value = object.metalness;
          else if (channel === 'opacity') value = object.opacity ?? 1;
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
