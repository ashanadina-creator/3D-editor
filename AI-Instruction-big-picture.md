# AI Instructions — Big Picture

Read this before changing code. Full details: [`AI-Instruction-readme-verbose.md`](./AI-Instruction-readme-verbose.md).

## Core Rules

1. **Inspect & extend, never duplicate.** Reuse existing engines (`src/engine/`), stores, and components. No parallel state, timeline, save, or undo stacks.
2. **Mobile-first & touch-friendly.** No hover-only or keyboard-only actions. Never let popovers/tooltips clip inside scroll containers.
3. **Why Add-Ons (`src/addons/`) & How to Build Them:**
   - **Purpose:** Keep optional/domain-specific tools (e.g. Terrain, Tree) modular, toggleable ON/OFF, and strictly separated from the core editor UI so adding or disabling features never bloats or breaks the core.
   - **Boundary:** Add-ons communicate with the core **only** through `EditorAddonContext` (`createOrUpdateObject`, `batchCreateOrUpdateObjects`, `openGeometryNodes`, `getSettings`/`setSettings`, `setGuidedStep`, `notify`) and register via `src/addons/registry.ts`.
   - **Ownership & Persistence:** Persist `sourceAddonId` on created `SceneObject`s; never bypass Data-Blocks, Save/Load, Undo/Redo, or Animation.
   - **Shared Foundations:** Never reinvent math, vertex groups, object helpers, or UI primitives inside an add-on—import them from `src/engine/` and `src/components/`.
4. **Always evaluate core systems:**
   - **Data-Block System:** Shared resources must be Data-Blocks (single source of truth across editors).
   - **Save / Load:** Native serialization preserves data, references, and backward compatibility (autosave + Zeliya). OBJ is export-only.
   - **Animation System:** Expose meaningful creative properties as animation targets using the existing Animation System—never invent a second timeline.
   - **Undo / Redo:** Route user-visible mutations through history using preview/commit transactions (no pointer-move spam, no partial state on cancel).
   - **Sequence Step Edit:** Reuse `SequenceStepEdit` for multi-stage touch tools.
5. **Global UI Components (Mandatory):**
   - **`Tabs` (`src/components/Tabs.tsx`):** Always use real connected tabs with border merging into the active panel. **Never** style tabs as standalone buttons/pills.
   - **`RadioGroup` (`src/components/RadioGroup.tsx`):** Always use for mutually exclusive single-choice groups (e.g. Draw Mode, Orientation, Selection Mode)—shared container + visible radio dots (`○` / `◉`). **Never** build them as disconnected look-alike buttons.
   - **Mobile Bottom-Menu Panels:** Panels opened from the bottom menu must cover the tool box on mobile (`< sm`) while keeping the bottom menu reachable.
6. **Definition of Done:** Core works, single source of truth, editors & viewport synced, saved/restored, undoable, mobile-usable, typecheck + build green, diff reviewed.
