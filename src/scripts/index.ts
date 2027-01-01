import type { EditorScriptDefinition } from './types';

export type { EditorScriptContext, EditorScriptDefinition } from './types';

/**
 * Vite discovers every *.script.ts file in this folder at build time.
 * Each discovered module must default-export one EditorScriptDefinition.
 * No runtime filesystem access or user-provided source evaluation is used.
 */
const scriptModules = import.meta.glob<EditorScriptDefinition>('./*.script.ts', {
  eager: true,
  import: 'default',
});

export const EDITOR_SCRIPTS: EditorScriptDefinition[] = Object.values(scriptModules)
  .filter((script) => Boolean(script?.id && script?.name && typeof script.run === 'function'))
  .sort((a, b) => a.name.localeCompare(b.name));
