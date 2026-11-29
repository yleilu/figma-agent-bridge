---
title: Deferred Capabilities — Spec-Completeness Backlog
created: 2026-06-27T16:00:00+08:00
tags:
  - figma-bridge
  - spec
  - backlog
  - deferred
type: reference
---

# Deferred Capabilities — Spec-Completeness Backlog

**What this is: the TBD list.** A capability belongs here only if it passes both tests:

1. **We will ship it.** Not "might". Not "if someone asks".
2. **A specific reason blocks it now.** The reason is named and checkable. *"Nobody has built it
   yet"* is not a blocker. It is a schedule.

The canonical shape is the team-library row below. We intend to source components from a team
library. We need a paid Figma plan to publish one. We do not have one, so we cannot check it.
Committed, blocked, blocker named.

**Not for** bugs, roadmap, wishes, settled decisions or internal quality work. See
[`docs/README.md`](README.md) for where each of those goes. Seven entries left this file on
2026-08-05 because they failed one test or the other.

**Why they're separate from bugs:** bugs are code↔spec mismatches. The spec declares it, the code is wrong, and the fix goes in the code. These gaps are spec↔principles mismatches. The spec itself never declared them, so the spec is incomplete relative to its governing principles. Those principles are principle 4 symmetry, principle 9 "expose every distinct capability" and principle 5 round-trip. See `principles.md`.

> **Process gate.** Do not fill these piecemeal. Before you implement any of these, run a spec-completeness audit. The audit sweeps the spec against principles 4, 9 and 5 and reports the full set. It does not report only the ones a sweep happened to hit. Then, for each feature: brainstorm → update the spec first → plan → build. The cascade follows the doc-management hierarchy. Several of these are one coherent family, and we should decide them together.

Surfaced 2026-06-27 during the comprehensive live tool sweep + per-issue spec review.

> **Audit 2026-08-05.** We re-checked every *Still deferred* item against `dev` after the
> tool-contract merge (`a6e90e0`). We checked by execution and not by reading the notes.
> At audit time nothing in Still deferred was complete. TEXT_PATH, grid
> track-sizing/child-placement, `create_tree` BOOLEAN_OPERATION, the auto-layout HUG default,
> unknown-key rejection on the create face, Community distribution and reconnect-with-backoff
> all still hold. We checked each one again in code. Two bugs listed below as open are now
> closed (`B17`, `B20`). The Figma plugin's apply extraction advanced by one of its four
> named field-applies. We added the `set_instance` `overrides` entry on 2026-08-04, and we
> leave it untouched on purpose. **Closed since the audit:** the `vectorNetwork` entry. Its
> per-point `cornerRadius` half shipped the same day (`a0c1909`). Its stated blocker was that it
> needed a struct grammar. It does not need one.

> **Audit 2026-07-29.** Shipped capabilities and already-fixed bug notes accumulated in this file among the live deferrals. Everything finished moved to [§ Shipped](#shipped--history) at the bottom. What remains above is genuinely deferred, and we checked it again against `dev` code. We routed two sections out entirely. They duplicated tracked QA-backlog items. See [§ Routed out](#routed-out-2026-07-29).

## Still deferred

### Principle 9 — real Figma capabilities not yet exposed

| Capability | Figma API (verified real) | Current status | What fulfilling it needs |
| ---------- | ------------------------- | -------------- | ------------------------ |
| **TEXT_PATH** (text on a path) | `figma.createTextPath(vector, startSegment, startPosition) → TextPathNode` (typings `^1.132.0`) | **Writer DEFERRED — M11 ship-gate failed live (2026-07-18):** `createTextPath` works and creates a TEXT_PATH. But `get_node` cannot recover the source-vector ref. `TextPathNode.vectorNodeId`/`startSegment`/`startPosition` are not exposed at runtime, and the node has no readable `vectorPaths`. So the write is write-only, and principle 5 defers it. Principle 5 says never ship a write-only tool. Text content does read back. Existing TEXT_PATH nodes still read type and text. ⚠️ The claimed preserved branch does not exist. `feat/m11-textpath` has zero commits that `dev` does not have, and its tip is an unrelated M12 merge. We checked that on 2026-08-05. History shows `a454c7f`, which added `createTextPath`, and `b28b93d`, which removed it again. Nothing was kept. To build this, we must write it fresh. ⚠️ It also fails this file's first test. The maintainer's stated reason for deferring is that it is too small to be worth building. That reason is not "we will ship it, blocked". We keep it here until a decision to drop it. **Re-checked 2026-08-05:** the branch still exists and stays unmerged. `packages/` carries only comments that explain the absence. ⚠️ The blocker may have moved. The 2026-07-18 finding was against typings 1.123.0. In 1.132.0 `TextPathNode` declares `vectorPaths` and `vectorNetwork` as readable, so the node's geometry can be read back after all. Still absent are `vectorNodeId`/`startSegment`/`startPosition`. They exist only as `createTextPath` parameters. So which vector it was built from, and where along it, remain unrecoverable. A shape round-trip may now be possible where a construction round-trip is not. Probe live before you decide. Typings and runtime disagreed on `PatternPaint` this same week. | Re-enable when the runtime surfaces the source-path ref on `TextPathNode` (then finish the export enrichment + merge `feat/m11-textpath`). |

- **Fixed position on scroll**: Figma's `numberOfFixedChildren` has no NodeSpec field. That
  flag is the prototype-time "fix position when scrolling" flag on a scrolling frame's first N
  children. So a bar that must stay pinned at the top cannot be authored, read, or scored. A
  fixture states the design intent nowhere. The prefs carry it as house taste. → **I93**
  (2026-09-03).
- **Text truncation**: `textTruncation` / `maxLines` are absent from the text struct. So a
  one-line text that ellipsizes when its FILL box shrinks cannot be built, read, or scored. The
  standard responsive answer for a long title beside actions is unbuildable through the bridge.
  → **I92** (2026-09-03).

### Blocked on an account we do not have

- Team-library component sourcing: we cannot check it. `team-library-registry.md` specs
  sourcing components from a published team library, and we designed the tool surface for it.
  But we need a paid Figma plan to publish a library
  (`docs/specs/team-library-registry.md` §Design constraints), and we do not have one. So we can exercise
  neither the publish side nor the consume side end-to-end. A library key cannot be produced to
  test against. The read path (`importComponentByKeyAsync` / `importComponentSetByKeyAsync`) is
  built, and we checked the error path live. Only the SUCCESS path is unproven. **To fulfil:** a
  paid plan, or a collaborator with one who can publish a fixture library we can target.

### Read round-trip limitations (JSON_REST_V1 gaps)

- **Per-point `strokeCap`, `strokeJoin`, `handleMirroring`, and region structure.** We narrowed
the scope on 2026-08-05, twice. Geometry was never the problem.
`path(NONZERO,"M0 0 C 50 0 50 100 100 100")` writes, applies and reads back byte-identical, open
or closed. `VectorPath` cannot carry what a `VectorNetwork` holds besides the path string.
`VectorPath` is only `{windingRule, data}`. A network carries vertices with per-point
`strokeCap`, `strokeJoin`, `cornerRadius` and `handleMirroring`, plus regions. The loss is
per-point styling, not shape, and it bites vectors authored elsewhere. Such a vector is drawn by
hand, or imported from SVG.
`cornerRadius` and `strokeCap` are now shipped (see below). That work settled the question this
entry was really blocked on. The `{…}` channel carries per-point detail as an index-keyed sparse
list (`corners=[1:10,2:20]`, `caps=[1:ARROW_LINES]`), so no struct grammar was needed. We removed
`handleMirroring` from the spec, and we did not defer it. It is editor state that changes nothing
rendered. `joins=` shipped too, after a false start worth recording. We first attributed it to a
Figma defect, because `get_node` hung to timeout when we wrote a per-point join. The hang was
ours. A node whose points disagree reports its node-level `strokeJoin` as `figma.mixed`, a
Symbol. The Figma plugin copied it raw into the export document. The reply crosses the boundary
through `ui.postMessage`, which structured-clones. A symbol throws there ("Cannot unwrap
symbol"), so the Figma plugin never sent the reply and the caller waited for its timeout.
We guarded the read, and 30,002ms became 7ms. Two fixes came from it. The first is `omitMixed`
for any raw read of a possibly-mixed property. The second is a reply path for a result that
cannot be serialized. That path answers with an error instead of nothing.
All that remains open is region structure, which has no index basis and no designed form.
**Blocker:** none. This entry is now down to one genuinely undesigned item.

### Distribution & publishing (surfaced 2026-07-10 — dev-ops workflow design)

- **Public Figma Community distribution: self-issued `fileKey`.** The Figma plugin sets `enablePrivatePluginApi: true` and reads `figma.fileKey`. Figma restricts that field to private/Organization plugins and Figma-owned resources. Figma bars public Community plugins from the file key on purpose ([developers.figma.com/docs/plugins/api/figma](https://developers.figma.com/docs/plugins/api/figma/)). So the Figma plugin cannot be published to the public Community as-is. **Current path:** the Figma plugin travels as a manifest-import payload. The Claude Code plugin package distributes it, and the user imports it. It is a privately distributed Figma plugin, so the private API stays available and no Figma review happens. **Deferred:** public Community distribution. We will discuss it before we build it. **Plan when we do it:** keep the same identity key name `fileKey` on the wire/register protocol. But populate it with an id we create ourselves. That id is a stable per-file id on the document, stored through `figma.root.setPluginData`/`getPluginData`. It survives sessions, and collaborators on the same file share it. The plan also removes `enablePrivatePluginApi`. This is transparent to the server, which already trusts whatever id the Figma plugin reports on `register`. Only the source of the value changes. Trade-off: we lose the real Figma file key, and with it the Figma REST-API correlation. The localhost bridge does not use that correlation today. See the dev-ops spec's distribution section.

### Dev-ops — deferred verification & follow-ups (surfaced 2026-07-11 — dev-ops workflow shipped)

We built the dev-ops workflow and merged it to dev. It holds the CI gate, the release pipeline and the npm-published Claude Code plugin package. See `docs/specs/dev-ops.md`. The parts a headless run checks are done and green. We treat the workflow as complete. The parts below need a real machine, a real app or a real release, and we defer them on purpose:

> ⚠️ **Flagged, not asserted (audit 2026-07-29):** this section is partially overtaken by events. `377ebde` (2026-07-26, *"distribute the plugin from npm; retire the committed bundle"*) changed the distribution model. The live-install checklist below was written against that model. Whoever owns dev-ops should re-read it before the checklist is trusted. The 2026-07-29 audit did not check the install flow itself. That flow is outside the QA-backlog scope.

- **Live installs (human, GUI/CLI):** the check covers that the user can install the Claude Code plugin on a box with Bun on PATH. It also covers that the user can run it there. The check also covers that the package installs inert, with no dependency-install step. Bun is a prerequisite of every route (`docs/specs/dev-ops.md` §3.1). So the check covers that a missing Bun reports the clear error the design promises, rather than failing silently. That error names the README check-install. The Windows path needs a live check too: Bun `.mcp.json` PATH resolution on a real Windows box. The Figma plugin manifest import needs one as well, from the path that `figma-setup` reports. The check also covers that an upgrade needs no re-import.
- **Windows coverage for the Claude Code plugin's hooks:** the shipped hooks are bash scripts that use `jq` and `curl`. Neither a Windows-native equivalent nor a graceful degradation exists when a shell or `jq` is absent. The behaviour there is unaddressed, not just unchecked.
- **P2 / P3 (non-code):** cloud CI runs the moment `dev` or a branch is pushed. `ci.yml` already fires. Branch protection on `main` and the release pipeline's actor exemption are GitHub ruleset configuration (`docs/specs/dev-ops.md` §5).

## Routed out (2026-07-29)

Two sections left this file because they duplicated items already tracked elsewhere. One source of truth per item: the QA backlog wins for anything with an id.

- **"Skill guidance (figma-design) — deferred improvements (surfaced 2026-07-16)"**: both bullets were verbatim duplicates of tracked skill items. *component-first extends to containers/shells* is **`S1`**. *don't pile masters at `[0,0]`* is **`S2`**. [`docs/scratch/qa/issues/3-skill.md`](scratch/qa/issues/3-skill.md) holds both, and it is the tracked home. That file carries the severity, the rule-text status and the A/B verification gate this file has no way to express. We removed them here, and nothing was lost.
- **"Skill guidance (figma-design) — deferred improvements (surfaced 2026-07-29 — change-feed)"**: *a large foreign `pending_edits` count means RE-EVALUATE, not replay* is now **`S16`** in `3-skill.md`. Its measurement carried across intact. A drain of 41 entries costs about 1.1k tokens, against about 3k to re-read the same 40-child subtree. So the crossover sits near the default drain limit. Its concentration-not-count caveat carried across intact too. ⚠️ The tool-side half stayed behind, and this file records it for whoever continues it. The change is to return the drain's `remaining.frames` buckets on every drain rather than only on truncation. That change would make the skill rule mechanical instead of heuristic. It is worth doing only if the rule proves hard to follow in practice. It is not specced, and that is deliberate.

---

# Shipped — history

This section holds the capabilities that were deferred here and then shipped. It keeps them for traceability. The "what fulfilling it needs" column is gone because we fulfilled it.

## Principle 9 — capabilities now exposed

| Capability | Merged | Notes |
| ---------- | ------ | ----- |
| **css-grid / GRID auto-layout** (M12) | `e87cc39` | `layout.mode:'GRID'` + `rows/cols/rowGap/colGap` on the `LayoutSpec` struct; writer/reader/plugin-apply all wired; feature-detected (principle 10 — degrades gracefully on old runtimes). |
| **GRID track sizing + child placement** (I56) | improvement batch B | Closes the follow-on the M12 row left open. `layout.rowSizes`/`colSizes` take a track atom per track (`1fr` / `240px` / `hug`). The child struct `cell` `{row, col, rowSpan, colSpan, align}` carries the anchor, the two spans and the two in-cell alignments. `setGridChildPosition` writes the anchor, because the two anchor indices are read-only. Both principle-10-gated per API, both round-trip (principle 5). ⚠️ **One assumption is not live-confirmed:** `frame.gridRowSizes[i]` may return a live handle, and Figma's own doc example mutates one in place. It may instead return a detached snapshot. The applier uses the documented in-place mutation, reads back, falls back to whole-array assignment, and names any track that survived neither. So the applier reports the failure either way, and never stays silent. Settle it with a live probe. |
| **Masks** — `node.isMask` (+ `maskType`) (M9) | `0fa4612` | Writer, plugin-apply and reader all handle mask round-trip. Sibling-ordering semantics documented. |
| **GROUP creation** — `figma.group(nodes)` (M10) | `f959647` | `group_nodes` tool added; GROUP **read** round-trip also wired (principle 5 — existing GROUP nodes no longer silently flattened). |
| **`create_tree` composites — `TRANSFORM_GROUP`** (M15) | `5e7f613` | Shipped as the `transform_group` tool. Decision: composites route to dedicated op tools rather than `create_tree`. `BOOLEAN_OPERATION` remains deferred above. |
| **Library/remote instance round-trip** (M14) | `7bc5618` | `get_node`/`get_nodes`/`inspect` return `component.{id, key, remote:true}` for an INSTANCE via `getMainComponentAsync` (feature-detected, principle 10). `create_node(INSTANCE)` prefers `importComponentByKeyAsync(key)` when `remote===true`, falls back to `id`. Every node the read returns complete holds the field: the requested one and, within `depth`, its descendants. The root-only gating this shipped with was B23. |

## Principle 4 — symmetry / CRUD holes now closed

| Capability | Merged | Notes |
| ---------- | ------ | ----- |
| **`delete_variables` / `delete_styles`** (M1a/M1b) | `1f8fada` | CRUD symmetry with `create_*` restored. |
| **`delete_page` handling (page-guard)** (M4) | `1f8fada` | Current-page guard added to `delete_node` — switches away then removes, or returns a clear error if it is the last page. |

## Shipped in the M-build (2026-07-18) — not previously tracked as deferred

We built and merged these as part of the M-items build. They arose from the same spec-completeness audit, but they were not in the tables above. So this file records them here for traceability.

| Capability | Merged sha | Notes |
| ---------- | ---------- | ----- |
| **Slots — define (createSlot via `update_component`) + fill (append into an instance's slot)** (M2) | `2c5e83f` | Slot definition on components + slot-filling on instances. |
| **VECTOR `vectorPaths` authoring + round-trip, the `path()` atom, re-homed `pointCount`/`innerRadius`/`sectionContentsHidden`, field-symmetry meta-test** (M3) | `4430194` | Closes the field-strip class for `vectorNodeId`/`booleanOperation`/`component`. Geometry round-trips. The per-point detail beside it was closed separately (below). |
| **Variable aliases round-trip (B2) + per-node explicit variable-mode selection** (M13) | `3453977` | Variable-alias expressions resolve through the alias chain on read. Per-node `variableMode` override field added. |
| **`transform_group` (`figma.transformGroup` repeat-pattern)** (M15) | `5e7f613` | Enables repeat-pattern layout via `figma.transformGroup`. |

## Per-point corner radii (2026-08-05)

| Capability | Merged sha | Notes |
| ---------- | ---------- | ----- |
| **Per-point `cornerRadius` on a VECTOR — read and write** | `a0c1909` | A hand-drawn shape's rounded corners used to flatten to sharp ones with nothing said. They now ride in the `path()` atom's `{…}` channel as an index-keyed sparse list (`corners=[1:10,2:20]`). The reader reads them from the network, and `setVectorNetworkAsync` writes them back. Live-verified both directions against a hand-drawn node. Settled the design question this file called a blocker: per-point detail needs no struct grammar. |
| **Per-point `strokeJoin` — read and write; the `figma.mixed` wire bug; a reply path that fails loudly** | _this cycle_ | `joins=[1:BEVEL]`, completing the per-point channel. The finding that the "Figma hang" was our own unguarded `figma.mixed` read lifted the block. The sentinel is a Symbol, `ui.postMessage` structured-clones, and the throw silently ate the reply. A 30,002ms timeout became a 7ms read. Also hardened the command reply, so an unserializable result answers `UNSERIALIZABLE_RESULT` rather than nothing. All live-verified. |
| **Per-point `strokeCap` — read and write; and the arrow-cap name bug** | _this cycle_ | An arrowhead is a stroke cap. So a line that points one way needs a different cap at each end, and the node-level field can hold only one. `caps=[1:ARROW_LINES]`, same sparse basis. Sparse here means *differs from the node's cap*. Figma stamps its node value onto every vertex, so comparing against NONE would have put `caps=[0:ROUND,1:ROUND]` on every stroked vector. Also fixed a silent principle 5 break. REST exports the two arrow caps as `LINE_ARROW`/`TRIANGLE_ARROW`, and the Figma Plugin API accepts only `ARROW_LINES`/`ARROW_EQUILATERAL`. So `get_node` on any arrow returned a spec `create_node` rejected. Reads normalize now. All live-verified. |

## Bug notes that this file carried until they were fixed

These sat in the deferred tables long after the code was corrected. We re-checked each one as fixed on 2026-07-29, at the cited line.

| Was listed as | Bug id | Fixed where |
| ------------- | ------ | ----------- |
| "Read round-trip limitations → `get_node` `profile` crashes on an unrecognized value" | **B4** | `read/project.ts:100-107` — the `!keys` guard replaced `=== null`. |
| "Read round-trip limitations → Rotated-node size/position read-back" | **B7** | `code.ts:299-307` — the Figma plugin enriches `doc.width`/`doc.height` from the Figma Plugin API (always unrotated), so the reader prefers them over the REST bbox. |
| "Read round-trip limitations → gradient angle reads back `linear(0)`" | **B1** | `node-spec-reader.ts` — the reader derives the transform from `gradientHandlePositions`. **`B17`** (the RADIAL/ANGULAR/DIAMOND identity fallback) is now closed too, by `cb9a6bf`. All four types derive the full transform from three handles and return it as `{tf=[…]}`. Re-checked 2026-08-05 by execution: linear, radial, angular and diamond each recover `tf=` rather than a fallback. |
| "Authoring ergonomics → `update_component` adds property definitions but does NOT bind them" | **B3** | `code.ts` returns `componentPropertyReferences`, and the reader reads it back. **`B20`** is now closed, by `2c4220d`: `profile:'full'` short-circuits to identity rather than an enumerated key list (`read/project.ts:99-106`), so it cannot omit a field again. Re-checked 2026-08-05 by execution: `full` keeps both `componentPropertyReferences` and `component`, and `minimal` still narrows. |
| "Test-infrastructure → **B-i** writer↔plugin field-symmetry test" | *(`I12`)* | Shipped with M3 (`4430194`): `packages/server/test/serialize/field-symmetry.test.ts`. ⚠️ Top-level-key granularity only. Struct members are unguarded, and that is how `text.runs` (**`B15`**) walked through. Residual tracked as `I12`. |

## See also

- `docs/principles.md` (principles 4, 5 and 9: why these are obligations)
- `docs/specs/tool-surface.md` · `docs/specs/expression-formats.md` (the spec these complete)
- `docs/reference/api-coverage.md` (canonical Figma-API coverage checklist: reconcile statuses here)
- `docs/scratch/qa/issues/README.md` (the QA backlog: the tracked home for anything with a B/M/I/S id)
- `docs/scratch/plans/2026-06-27-bug-sweep-fixes.md` (the bug-fix pass these are deferred from)
