import React, { useMemo, useState } from 'react';
import { Heart, Mountain, Puzzle, TreePine } from 'lucide-react';
import { ANIME_GIRL_ADDON_ID, BUILTIN_ADDONS, TERRAIN_ADDON_ID, TREE_ADDON_ID } from '../addons/registry';
import {
  AddonGuidedStep,
  AddonObjectPayload,
  EditorAddonContext,
  EditorAddonManifest,
  EditorAddonsState,
} from '../addons/types';
import { TerrainEditorPanel } from '../addons/terrain/TerrainEditorPanel';
import { TreeGeneratorPanel } from '../addons/tree/TreeGeneratorPanel';
import { AnimeGirlGeneratorPanel } from '../addons/animeGirl/AnimeGirlGeneratorPanel';
import { SceneObject } from '../engine/types';

interface AddonsPanelProps {
  addonsState: EditorAddonsState;
  onToggleAddon: (addonId: string, enabled: boolean) => void;
  onUpdateAddonSettings: (addonId: string, settings: Record<string, unknown>) => void;
  objects: SceneObject[];
  selectedObject: SceneObject | undefined;
  activeObject: SceneObject | undefined;
  onCreateOrUpdateObject: (payload: AddonObjectPayload) => string;
  onBatchCreateOrUpdateObjects?: (payloads: AddonObjectPayload[]) => string[];
  onOpenGeometryNodes?: (objectId?: string) => void;
  onNotify: (message: string) => void;
  onSetGuidedStep: (step: AddonGuidedStep | null) => void;
}

function getAddonIcon(manifest: EditorAddonManifest) {
  if (manifest.id === TERRAIN_ADDON_ID) {
    return <Mountain className="w-4 h-4 text-emerald-300" />;
  }
  if (manifest.id === ANIME_GIRL_ADDON_ID) {
    return <Heart className="w-4 h-4 text-pink-300" />;
  }
  if (manifest.id === TREE_ADDON_ID) {
    return <TreePine className="w-4 h-4 text-emerald-300" />;
  }
  return <Puzzle className="w-4 h-4 text-sky-300" />;
}

export const AddonsPanel: React.FC<AddonsPanelProps> = ({
  addonsState,
  onToggleAddon,
  onUpdateAddonSettings,
  objects,
  selectedObject,
  activeObject,
  onCreateOrUpdateObject,
  onBatchCreateOrUpdateObjects,
  onOpenGeometryNodes,
  onNotify,
  onSetGuidedStep,
}) => {
  const [selectedAddonId, setSelectedAddonId] = useState<string | null>(() => {
    const firstEnabled = BUILTIN_ADDONS.find((m) => addonsState[m.id]?.enabled);
    return firstEnabled?.id ?? null;
  });

  const activeManifest = BUILTIN_ADDONS.find((m) => m.id === selectedAddonId);
  const activeEnabled = Boolean(activeManifest && addonsState[activeManifest.id]?.enabled);

  const addonCtx = useMemo<EditorAddonContext | null>(() => {
    if (!activeManifest) return null;
    const id = activeManifest.id;
    return {
      objects,
      selectedObject,
      activeObject,
      createOrUpdateObject: onCreateOrUpdateObject,
      batchCreateOrUpdateObjects: onBatchCreateOrUpdateObjects,
      openGeometryNodes: onOpenGeometryNodes,
      notify: onNotify,
      getSettings: <T = Record<string, unknown>>() => addonsState[id]?.settings as T | undefined,
      setSettings: <T = Record<string, unknown>>(next: T) => {
        onUpdateAddonSettings(id, next as Record<string, unknown>);
      },
      setGuidedStep: onSetGuidedStep,
    };
  }, [
    activeManifest,
    addonsState,
    objects,
    selectedObject,
    activeObject,
    onCreateOrUpdateObject,
    onBatchCreateOrUpdateObjects,
    onOpenGeometryNodes,
    onNotify,
    onUpdateAddonSettings,
    onSetGuidedStep,
  ]);

  return (
    <div className="max-w-3xl mx-auto space-y-3">
      {/* Add-On Engine Header & Installed List */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Puzzle className="w-4 h-4 text-emerald-300 shrink-0" />
          <span className="text-xs font-semibold text-slate-200 truncate">
            Add-On Engine
          </span>
        </div>
        <span className="text-[10px] text-slate-400">
          {BUILTIN_ADDONS.filter((a) => addonsState[a.id]?.enabled).length}/{BUILTIN_ADDONS.length} aktif
        </span>
      </div>

      <div className="space-y-1.5">
        {BUILTIN_ADDONS.map((manifest) => {
          const enabled = Boolean(addonsState[manifest.id]?.enabled);
          const isSelected = selectedAddonId === manifest.id && enabled;
          return (
            <div
              key={manifest.id}
              className={`rounded-xl border p-2.5 transition-colors ${
                isSelected
                  ? 'bg-[#202731] border-emerald-400/45'
                  : 'bg-[#1f242e] border-white/10'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#151a22] border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                  {getAddonIcon(manifest)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-semibold text-slate-100">{manifest.name}</span>
                    <span className="text-[10px] text-slate-400">v{manifest.version}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                    {manifest.description}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {enabled && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedAddonId(isSelected ? null : manifest.id)
                      }
                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                        isSelected
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-[#262d3b] text-emerald-200 border-emerald-400/30'
                      }`}
                    >
                      {isSelected ? 'Tutup' : 'Buka'}
                    </button>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`${enabled ? 'Nonaktifkan' : 'Aktifkan'} ${manifest.name}`}
                    onClick={() => {
                      const next = !enabled;
                      onToggleAddon(manifest.id, next);
                      if (next) {
                        setSelectedAddonId(manifest.id);
                      } else if (selectedAddonId === manifest.id) {
                        setSelectedAddonId(null);
                        onSetGuidedStep(null);
                      }
                    }}
                    className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                      enabled ? 'bg-emerald-500' : 'bg-slate-600'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                        enabled ? 'translate-x-4' : ''
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Active Add-on Workspace (strictly separated from core editor UI) */}
      {activeManifest && activeEnabled && addonCtx && (
        <div className="pt-2.5 border-t border-white/10">
          {activeManifest.id === TERRAIN_ADDON_ID && (
            <TerrainEditorPanel ctx={addonCtx} />
          )}
          {activeManifest.id === ANIME_GIRL_ADDON_ID && (
            <AnimeGirlGeneratorPanel ctx={addonCtx} />
          )}
          {activeManifest.id === TREE_ADDON_ID && (
            <TreeGeneratorPanel ctx={addonCtx} />
          )}
        </div>
      )}
    </div>
  );
};
