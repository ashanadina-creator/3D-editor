import { EditorAddonManifest, EditorAddonsState } from './types';

export const TERRAIN_ADDON_ID = 'terrain-editor';
export const TREE_ADDON_ID = 'tree-generator';
export const ANIME_GIRL_ADDON_ID = 'anime-girl-generator';

export const BUILTIN_ADDONS: EditorAddonManifest[] = [
  {
    id: TERRAIN_ADDON_ID,
    name: 'Terrain & Cliff Editor',
    version: '1.0.0',
    author: 'Zeliya Sample Add-on',
    category: 'environment',
    description:
      'Generator & sculpt heightmap untuk membuat tebing batu berlapis, plateau rumput, jalan tanah, dan jurang sungai bergaya fantasi.',
    accent: 'emerald',
  },
  {
    id: ANIME_GIRL_ADDON_ID,
    name: 'Anime Girl Generator',
    version: '2.0.0',
    author: 'Zeliya3D',
    category: 'modeling',
    description: 'Generator base mesh karakter anime 3D berbasis profil torso, kepala, dan anggota tubuh dengan geometri native editor.',
    accent: 'violet',
  },
  {
    id: TREE_ADDON_ID,
    name: 'Tree Generator',
    version: '1.0.0',
    author: 'Zeliya Sample Add-on',
    category: 'environment',
    description:
      'Generator pohon prosedural (Oak, Pinus, Sakura, Birch, Willow) dengan akar, cabang bercabang, kanopi cluster/kartu daun, dan material node otomatis.',
    accent: 'emerald',
  },
];

export function getAddonManifest(id: string): EditorAddonManifest | undefined {
  return BUILTIN_ADDONS.find((item) => item.id === id);
}

export function createDefaultAddonsState(): EditorAddonsState {
  const state: EditorAddonsState = {};
  for (const manifest of BUILTIN_ADDONS) {
    state[manifest.id] = {
      enabled: true,
    };
  }
  return state;
}

export function mergeAddonsState(raw: unknown): EditorAddonsState {
  const defaults = createDefaultAddonsState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
  const input = raw as Record<string, unknown>;
  const merged: EditorAddonsState = { ...defaults };

  for (const [id, entry] of Object.entries(input)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as { enabled?: unknown; settings?: unknown };
    merged[id] = {
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : (defaults[id]?.enabled ?? false),
      ...(obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)
        ? { settings: obj.settings as Record<string, unknown> }
        : defaults[id]?.settings
        ? { settings: defaults[id].settings }
        : {}),
    };
  }
  return merged;
}

export function countEnabledAddons(state: EditorAddonsState): number {
  return BUILTIN_ADDONS.reduce((acc, item) => acc + (state[item.id]?.enabled ? 1 : 0), 0);
}

export function normalizeAddonId(id?: string): string | undefined {
  if (!id) return undefined;
  if (id === 'tree') return TREE_ADDON_ID;
  if (id === 'terrain') return TERRAIN_ADDON_ID;
  return id;
}

export function isAddonEnabled(
  state: EditorAddonsState | undefined,
  addonId?: string
): boolean {
  const normalized = normalizeAddonId(addonId);
  if (!normalized) return true;
  if (!state) return true;
  return Boolean(state[normalized]?.enabled);
}

export function getAddonLabel(addonId: string): string {
  const normalized = normalizeAddonId(addonId) ?? addonId;
  return getAddonManifest(normalized)?.name ?? normalized;
}

