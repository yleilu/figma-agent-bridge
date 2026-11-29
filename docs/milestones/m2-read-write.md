---
title: M2 — Parse, Read & Simple Write
created: 2026-06-25T15:30:00+08:00
tags:
  - milestone
  - figma-bridge
  - tool-surface
type: milestone
status: done
---

# M2 — Parse, Read & Simple Write

## Goal

The substrate plus everything an agent needs to **read any design and make simple
single-target edits**, on the new clean-start spec. Greenfields the tool + value layers;
keeps the bridge (M1). Governed by principles 1, 4-12 and 14.

The agent can **read any design in the new grammar + read-model and make simple edits**
(create/update a node, bind a token, page/selection/viewport ops) — round-trip-safe.

## Scope

1. **Parsers / foundations:** `NodeSpec` (the one round-trip shape) + the frozen server↔plugin command registry.
2. **Parsers / foundations:** The atom expression grammar — **both faces** (parse + render) with a round-trip suite.
3. **Parsers / foundations:** Read-model infra: opaque cursor (list reads), depth + always-on budget + truncation-receipt drill-by-id (tree reads), `fields` projection + presets, `match` filter.
4. **Parsers / foundations:** The pure write-converter (`specToFigma`, omitted-untouched semantics).
5. **Reads (all):** `inspect` · `get_node` · `get_nodes` · `search` · `list_pages` · `get_selection` · `get_styles` · `get_variables` · `get_components` · `list_fonts` · `get_reactions` · `get_plugin_data` · `get_annotations` · `export` · `status` / `connect`.
6. **Simple (single-target) writes:** `create_node` (one node) · `update_node` · `delete_node` · `set_selection` · `set_focus` · `create_page` / `set_current_page` / `duplicate_page` · `create_from_svg` · `create_image` · `bind_variable` (bind an existing variable) · `set_plugin_data` · `set_reactions` · `set_annotations`.
7. **Capstone — round-trip-proof slice:** `get_node` ↔ `update_node` + `bind_variable`, end-to-end through the real plugin — locks principles 4 and 5 (symmetric round-trip), the read-model, and feature-detect honesty (principle 10) before the M3 fan-out.

## Exit criteria

- None. The record sets no exit criteria.

## Out of scope

- **Carried to M3 / verification:** `create_tree`/`create_component` still old-format (M3
  rebuilds them); per-side-stroke write `TODO(M3)`; the Variables runtime re-introspection
  (gates M3 DS-authoring); package.json exports hardening; and the **live-Figma manual
  verification** (the suite is mock-plugin-over-real-relay / headless).
- **Boundary with M3:** out of scope here are `create_tree` (recursive + ref-pool), which is **M3**,
  and variable/style **authoring**, which is **M3**. The in-scope side of the boundary is
  `create_node` (single, simple) and `bind_variable` (use an *existing* variable), both in Scope
  item 6. M2 can *use* the design system. M3 *builds* it. (`apply_style` — applying an existing style —
  ships in **M3** alongside style authoring, a deliberate grouping exception to the use-in-M2
  rule, since style application travels with the styles it applies.)

## Supersedes

- None.

## Specs

- Grammar: [[figma-bridge/docs/specs/expression-formats]]
- Inputs (not specs): requirements: [[figma-bridge/docs/reference/figma-task-checklist]] · ceiling: [[figma-bridge/docs/reference/figma-plugin-api]] · practice (principle 12): [[figma-bridge/docs/reference/figma-professional-practice]].
- Working docs (untracked — `docs/scratch/` is gitignored):
  - Design: `docs/scratch/tool-surface-design.md` (the 47-tool surface + Resolved decisions).
  - Build plan (P0 + slice detailed): `docs/scratch/plans/2026-06-25-tool-surface-clean-build-plan.md`.
