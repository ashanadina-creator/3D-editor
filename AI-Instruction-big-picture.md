# AI Instructions — Big Picture

Read this before changing code. Full details: [`AI-Instruction-readme-verbose.md`](./AI-Instruction-readme-verbose.md).

## App Design Goal & Scope

- **Purpose:** 100% focused on **game development asset creation** (mobile-first).
- **8 Pillar Systems (End-to-End):**
  1. **Box Modeling** (strong primary focus)
  2. **Procedural Modeling** (modifiers / geometry nodes)
  3. **Physics** (to aid natural modeling)
  4. **UV Editor**
  5. **Rigging**
  6. **Animation**
  7. **Driver System**
  8. **Data-Blocks**
- **Explicit Non-Goals (Do NOT build):**
  - **NO** Blender-style production renderer (offline/raytracing/compositor).
  - **NO** Sculpt tools (too heavy for target workflow/devices).
- **Core vs Single-System Rule:**
  - Feature only needed by **1 pillar system** → keep it **inside that system** (do NOT add to core).
  - Feature needed by **2+ pillar systems** (e.g. *Constraints* used by Modeling, Rigging, and Drivers) → build/promote it as a **shared core engine** in `src/engine/` so every system stays synchronized without duplication.

## Core Rules

1. **Inspect & extend, never duplicate.** Reuse existing engines (`src/engine/`), stores, and components. No parallel state, timeline, clock, driver loop, save, or undo stacks. If two systems overlap (e.g. Rig, Animation, Drivers), unify them proactively instead of patching both separately.
2. **Mobile-first & touch-friendly.** No hover-only or keyboard-only actions. Never let popovers/tooltips clip inside scroll containers.
3. **Why Add-Ons (`src/addons/`) & How to Build Them:**
   - **Purpose:** Keep optional/domain-specific tools (e.g. Terrain, Tree) modular, toggleable ON/OFF, and strictly separated from the core editor UI so adding or disabling features never bloats or breaks the core.
   - **Boundary:** Add-ons communicate with the core **only** through `EditorAddonContext` (`createOrUpdateObject`, `batchCreateOrUpdateObjects`, `openGeometryNodes`, `getSettings`/`setSettings`, `setGuidedStep`, `notify`) and register via `src/addons/registry.ts`.
   - **Ownership & Persistence:** Persist `sourceAddonId` on created `SceneObject`s; never bypass Data-Blocks, Save/Load, Undo/Redo, or Animation.
   - **Shared Foundations:** Never reinvent math, vertex groups, object helpers, or UI primitives inside an add-on—import them from `src/engine/` and `src/components/`.
4. **Always evaluate core systems:**
   - **Data-Block System:** Shared resources must be Data-Blocks (single source of truth across editors).
   - **Save / Load:** Native serialization preserves data, references, and backward compatibility (autosave + Zeliya). OBJ is export-only.
   - **Animation & Driver Sync:** One timeline (`sceneAnimation`) and one deterministic evaluation pipeline (**Base → Keyframes → Drivers → Preview-only**). Never mutate base state on playback/scrub.
   - **Undo / Redo:** Route user-visible mutations through history using preview/commit transactions (no pointer-move spam, no partial state on cancel).
   - **Sequence Step Edit:** Reuse `SequenceStepEdit` for multi-stage touch tools.
5. **Global UI Components (Mandatory):**
   - **`Tabs` (`src/components/Tabs.tsx`):** Always use real connected tabs with border merging into the active panel. **Never** style tabs as standalone buttons/pills.
   - **`RadioGroup` (`src/components/RadioGroup.tsx`):** Always use for mutually exclusive single-choice groups (e.g. Draw Mode, Orientation, Selection Mode)—shared container + visible radio dots (`○` / `◉`). **Never** build them as disconnected look-alike buttons.
   - **Mobile Bottom-Menu Panels:** Panels opened from the bottom menu must cover the tool box on mobile (`< sm`) while keeping the bottom menu reachable.
6. **Definition of Done:** Core works, single source of truth, editors & viewport synced, saved/restored, undoable, mobile-usable, typecheck + build green, diff reviewed.

