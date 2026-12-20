# AI Instructions — 3D Editor Architecture

> **Read this document before implementing any feature, tool, editor, UI, state, or data workflow.**
>
> This repository is a multi-editor 3D application, not a collection of independent screens. New work must integrate with the existing architecture and preserve cross-editor consistency.

## 1. First principles

1. **Inspect before implementing.** Trace the relevant existing components, providers, engines, hooks, state stores, serializers, and tests before changing code. Search the repository for existing implementations and usages.
2. **Extend, do not duplicate.** Reuse the established systems described below. Do not create a parallel data store, history stack, save mechanism, animation timeline, or multi-step tool framework for one feature.
3. **Think across the whole application.** A feature may be visible in one editor but its data can be consumed by other editors, tools, the viewport, and project persistence. Identify those relationships before coding.
4. **Preserve existing behavior.** Avoid broad rewrites for a narrow feature. Keep compatibility with existing projects and existing workflows.
5. **Mobile first is mandatory.** Design and implement for touch devices and small screens first. Do not assume a mouse, hover, keyboard shortcuts, large display, or desktop-only interaction. Only spend effort on desktop-specific improvements when explicitly requested.
6. **Follow the current codebase conventions.** Use the actual APIs and patterns found in the repository. The descriptions below express architectural responsibilities; they are not permission to invent APIs that do not exist.

## 2. Core systems — always consider them

Before implementing a feature, explicitly evaluate its relationship to each system below. Integrate where relevant; do not force irrelevant integrations.

### 2.1 Data-Block System

The Data-Block System is the shared data foundation for application resources. Data must not become trapped inside the UI component or editor that created it when it should be reusable elsewhere.

When introducing or changing data:

- Determine whether it represents a reusable application resource that should be a Data-Block.
- Use the existing Data-Block engine/provider/system and its established React component or wrapper integration. Inspect its implementation and conventions first.
- Keep resource identity, ownership, references, lifecycle, and synchronization consistent with the existing architecture.
- Make data accessible to every relevant consumer without creating editor-specific copies that silently diverge.
- Keep editor UI as a view/controller of shared data, not an independent source of truth.
- Consider whether the resource should be usable by more than one editor or feature. Data-Blocks are not limited to images.
- Handle creation, updates, deletion, references, and cleanup consistently.
- Do not bypass the Data-Block System with a local-only state object when the data is intended to be shared or persisted.

**Ask:** Could another editor, tool, or system need this data? If yes, should it be represented as a Data-Block?

### 2.2 Save / Load System

The Save System must preserve the project, not merely export the currently visible result.

For every new persistent feature:

- Inspect the existing project save/load format and the Zeliya and OBJ workflows before implementing persistence.
- Determine which data belongs in the native project format and which data is intentionally export-only.
- Integrate persistent state with the existing serializer, deserializer, and project lifecycle. Do not create a feature-specific save file or an unrelated persistence mechanism.
- Ensure loading restores the feature correctly, including references to shared Data-Blocks.
- Include relevant settings and state that users reasonably expect to survive reloads.
- Consider browser reload/recovery behavior and the existing browser cache/autosave mechanism.
- Preserve compatibility with older projects. Add safe defaults or migrations when introducing new serialized fields.
- Do not serialize transient UI state indiscriminately. Decide deliberately what is project state, session state, or temporary interaction state.
- Test round trips: create/change data → save → load → verify the same result and relationships.
- Verify that export formats such as OBJ only receive data they can actually represent; do not confuse an interchange export with a complete native project backup.

**Ask:** If the user saves, closes or reloads the application, will this feature return in a valid and usable state?

### 2.3 Animation System

Animation is not only for moving objects in the 3D viewport. UI and editor values may also be meaningful animation targets.

Whenever adding a new value, property, parameter, or state, consider whether users may want to animate it over time.

Examples include:

- Object transforms and other animatable scene properties.
- Material parameters such as color, roughness, and opacity.
- Modifier parameters and procedural values.
- Light, camera, and environment properties.
- Brush or tool parameters when time-varying behavior is meaningful.
- UI-controlled values that represent actual project properties, rather than temporary presentation state.

Before implementing an animatable value:

- Inspect the existing Animation System, its supported target/property model, keyframe workflow, and UI integration.
- Determine whether the new value should be exposed as an animation target.
- Reuse the established keyframe and evaluation mechanisms. Do not invent a second timeline or keyframe store.
- Ensure animated evaluation updates the same underlying data consumed by the viewport and relevant editors.
- Preserve the distinction between a property's base value, its animated/evaluated value, and temporary interaction previews where the existing architecture makes that distinction.
- Make animation discoverable and usable from the appropriate mobile-friendly UI.
- Consider interpolation, value types, valid ranges, and behavior when a target is removed or renamed.
- Do not make every UI detail animatable by default. Purely decorative state, temporary menus, hover effects, and ephemeral interaction feedback generally do not belong in project animation.

**Ask:** Is this value part of the user's creative result, and would animating it provide meaningful control? If yes, integrate it with the Animation System.

### 2.4 Undo / Redo System

Every user-facing operation that changes project data should be evaluated for Undo/Redo support.

When implementing mutations:

- Inspect the existing Undo/Redo architecture and follow its command, transaction, snapshot, or history conventions.
- Route user-visible project changes through the established history mechanism.
- Group multi-step operations into one sensible undoable action when appropriate.
- Ensure undo and redo restore all affected data, references, selections, and dependent state required for consistency.
- Avoid recording every pointer/touch movement as a separate history entry. Use the existing preview/commit or transaction pattern where available.
- Avoid duplicate history entries when one operation updates several related resources.
- Ensure cancelled operations do not leave partial mutations or unwanted history entries.
- Consider interactions with Data-Blocks, animation data, modifiers, materials, and project serialization.
- Do not add a feature-specific undo stack.

Not every UI interaction needs history. Opening a menu, changing a temporary panel layout, or moving a non-persistent cursor generally should not create project history unless the existing application explicitly treats it as persistent state.

**Ask:** If the user makes a mistake with this operation, can they undo it and redo it without losing data or breaking references?

## 3. Reusable component — Sequence Step Edit

Use the existing **Sequence Step Edit** reusable React component for tools whose operation intentionally consists of multiple sequential editing stages.

This component exists to make multi-stage tools understandable and consistent, particularly on touch devices.

Its responsibilities include:

- Clearly communicating in the 3D viewport that a sequence-based tool is active.
- Showing the current step and concise instructions describing what the user should do next.
- Providing consistent visual feedback for the active tool, including the established animated tool-button treatment while the sequence is unfinished.
- Managing or reflecting progression through the sequence according to the existing component contract.
- Allowing the tool to finish cleanly and return to the Select tool when the operation is complete.
- Keeping interaction understandable without requiring a mouse or desktop keyboard.

When building or modifying a multi-stage tool:

1. Inspect the Sequence Step Edit component and an existing tool that uses it.
2. Reuse the component rather than implementing a one-off instruction overlay or independent step indicator.
3. Let the tool provide its step definitions, instructions, and stage-specific behavior through the established API.
4. Keep the actual geometry/data operation in the tool or engine, not inside a generic presentation component.
5. Ensure touch-up, cancellation, confirmation, and stage transitions follow the established interaction contract.
6. Avoid adding unnecessary Next buttons if the established interaction uses touch gestures to advance.
7. Ensure the user can understand the current stage and the next action at a glance on a small screen.

Do not use this component for every ordinary one-step tool. Use it when a workflow genuinely has sequential stages.

**Ask:** Does this tool require the user to complete more than one distinct editing stage? If yes, can Sequence Step Edit provide the shared interaction?

## 4. Cross-system integration checklist

For every feature, review this checklist before considering implementation complete:

| Concern | Questions |
|---|---|
| Shared data | Should this be a Data-Block? Can all relevant editors access the same source of truth? |
| Persistence | Does native save/load preserve the feature and its references? |
| Animation | Are any newly introduced creative values meaningful animation targets? |
| History | Can project mutations be undone and redone safely? |
| Multi-stage UX | Does this tool need Sequence Step Edit? |
| Viewport | Does the viewport reflect the authoritative data and evaluated values? |
| Other editors | Do related editors stay synchronized rather than maintaining stale copies? |
| Lifecycle | What happens on create, duplicate, rename, delete, reload, and cancellation? |
| Mobile | Is the entire workflow practical with touch and a small screen? |
| Compatibility | Do existing projects and established workflows continue to work? |

A "not applicable" decision is acceptable, but it should be deliberate. Do not silently overlook a system.

## 5. UI and interaction principles

- Build mobile-first: prioritize compact layouts, reachable controls, touch targets, and clear hierarchy.
- Do not rely on hover to reveal essential actions or information.
- Do not require right-click, drag-and-drop, or keyboard shortcuts as the only way to complete an operation.
- Provide touch-friendly alternatives for operations traditionally associated with mouse gestures.
- Keep viewport space usable. Panels and docks must not accidentally consume or obscure the main editing area.
- Ensure menus, dropdowns, popovers, and tooltips are not clipped by parent containers or viewport boundaries.
- Make long toolbars, docks, and menus scrollable within the available screen area.
- Keep interaction states explicit: idle, previewing, active, committing, cancelled, and completed where relevant.
- Prefer reusable components for recurring interaction patterns. Do not create a generic abstraction for a one-off case without a clear reuse need.
- If a control edits a project property, connect it to the real underlying property; do not let UI-only state masquerade as saved project data.

## 6. Implementation workflow for AI contributors

Follow this sequence for each task:

1. **Understand the request.** Identify the user-visible behavior, affected data, editors, tools, and expected mobile interaction.
2. **Explore the repository.** Find the relevant implementation, existing shared systems, similar features, and all important consumers.
3. **Map integrations.** Decide how Data-Blocks, Save/Load, Animation, Undo/Redo, and Sequence Step Edit apply. Identify dependencies and lifecycle behavior.
4. **Plan the smallest coherent change.** Prefer extending existing abstractions over introducing parallel infrastructure.
5. **Implement the engine/data behavior first.** Keep core operations separate from React presentation where the architecture expects that separation.
6. **Connect the UI.** Use existing providers, hooks, wrappers, and reusable components. Design mobile-first.
7. **Verify cross-system behavior.** Test relevant editor synchronization, undo/redo, save/load round trips, animation evaluation, and multi-stage completion.
8. **Run checks.** Execute the available type checks, linting, tests, and production build where possible. Fix regressions caused by the change.
9. **Review the diff.** Look for duplicate state, dead code, stale references, missing cleanup, desktop-only assumptions, and unrelated changes.
10. **Report accurately.** Summarize what changed, which integrations were made, what was tested, and any known limitations. Never claim a check passed if it was not run.

## 7. Architecture change rules

If a task genuinely requires changing one of the core systems:

- Inspect every important consumer before changing its contract.
- Preserve or deliberately migrate existing data and behavior.
- Update all affected integrations in the same coherent change.
- Avoid compatibility shims that create two competing sources of truth.
- Add or update tests for the system contract and its consumers.
- Update this document if the architecture's responsibilities or integration rules materially change.

Do not assume that a system is absent because its implementation is not immediately obvious. Search thoroughly before concluding that a new system is needed.

## 8. Definition of done

A feature is not complete merely because its button or panel appears.

It is complete when:

- Its core behavior works.
- It uses the correct shared source of truth.
- Relevant editors and the viewport remain synchronized.
- Its project data is saved and restored when persistence is expected.
- Its project mutations participate in Undo/Redo when appropriate.
- Meaningful creative values are considered for Animation System integration.
- Multi-stage tools use Sequence Step Edit when appropriate.
- The workflow is usable on a small touch screen.
- Existing features and projects are not regressed.
- Relevant checks have been run and their results reported.

---

**Core reminder:** Before creating a new UI, tool, value, or system, think beyond the immediate screen. Consider how the feature participates in the Data-Block, Save/Load, Animation, and Undo/Redo systems, and whether it should use Sequence Step Edit. The goal is one coherent 3D editor whose systems work together—not isolated features that happen to share a viewport.
