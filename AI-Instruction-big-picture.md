# AI Instructions — Big Picture

Read this before changing code. For full details, see [`AI-Instruction-readme-verbose.md`](./AI-Instruction-readme-verbose.md).

## Core Rules

1. **Inspect & extend, never duplicate.** Reuse existing stores, engines, and components. No parallel state, timeline, save, or undo stacks.
2. **Mobile-first & touch-friendly.** No hover-only or keyboard-only actions. Never let popovers/tooltips clip inside scroll containers.
3. **Always evaluate core systems:**
   - **Data-Block System:** Shared resources must be Data-Blocks (single source of truth across editors).
   - **Save / Load:** Native project serialization must preserve data, references, and backward compatibility (autosave + Zeliya). OBJ is export-only.
   - **Animation System:** Expose meaningful creative properties as animation targets using the existing Animation System—never invent a second timeline.
   - **Undo / Redo:** Route user-visible project mutations through history using preview/commit transactions (no pointer-move spam, no partial state on cancel).
   - **Sequence Step Edit:** Reuse `SequenceStepEdit` for multi-stage touch tools.
4. **UI Conventions:**
   - **Global `Tabs` (`src/components/Tabs.tsx`):** Always use the shared connected `Tabs` component (real folder-style tabs with clear border merged seamlessly into the active tab body). **Never** build tabs as standalone rounded buttons/pills.
   - **Mobile Bottom-Menu Panels:** Panels opened from the bottom menu bar must cover the tool box on mobile (`< sm`) while keeping the bottom menu bar accessible.
5. **Definition of Done:** Core works, single source of truth, editors & viewport synced, saved/restored, undoable, mobile-usable, typecheck + build green, and diff reviewed.
