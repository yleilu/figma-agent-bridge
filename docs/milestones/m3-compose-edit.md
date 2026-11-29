---
title: M3 — Compose, Edit & Batch
created: 2026-06-25T15:30:00+08:00
tags:
  - milestone
  - figma-bridge
  - tool-surface
type: milestone
status: done
---

# M3 — Compose, Edit & Batch

## Goal

The powerful layer on top of [[figma-bridge/docs/milestones/m2-read-write|M2]]: composable construction, bulk edit, design-system authoring,
and components/instances. Builds on M2's foundations + the proven round-trip; completes the
47-tool surface.

Build whole trees, bulk-edit at scale, author the design system, and compose reusable
components — the full 47-tool surface complete.

## Scope

1. **Composable construction:** `create_tree` (recursive + ref-pool) · `clone_node` · `reparent_node` · `reorder_children` · `boolean_op` · `flatten`. (*`boolean_op`/`flatten` sit here as compositional geometry ops — single-call multi-input, not M2 simple writes.*)
2. **Bulk:** `batch` — the one generic multi-target edit path (homogeneous + heterogeneous; in-order, partial-success, best-effort).
3. **Design-system authoring:** `create_variables` (+ modes) · `update_variables` (mode lifecycle) · `create_styles` · `update_styles` · `apply_style`.
4. **Components & instances:** `create_component` · `update_component` · `combine_variants` · `swap_component` · `set_instance`.

## Exit criteria

- None. The record sets no exit criteria.

## Out of scope

- **Carried to verification:** live-Figma manual verification (the suite is
  mock-plugin-over-real-relay / headless) — incl. the `create_tree` boolean strict-default
  guard and the Variables authoring members (addMode/setValueForMode/scopes/codeSyntax),
  which build against the typings + mock but want a real-sandbox re-introspection; per-op
  warnings are not surfaced through `batch`'s result shape (documented boundary).

## Supersedes

- The old-lineage M4 plan "Tool-Surface Harvest" (45 tools) → the clean-start 47-tool surface **replaces**
  (not extends) it; the compose/write capability M4 would have added is delivered natively across
  M2/M3. Why: the clean-start surface replaces the old-spec surface.

## Specs

- None named.
- Working doc (untracked): build plan (later phases sketched): `docs/scratch/plans/2026-06-25-tool-surface-clean-build-plan.md`.
