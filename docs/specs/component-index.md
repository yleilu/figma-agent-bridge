---
title: "Component Index"
created: 2026-07-08T19:30:00+08:00
tags:
  - figma-bridge
  - specs
  - components
  - index
  - search
  - cache
type: spec
related:
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/specs/tool-surface]]"
  - "[[figma-bridge/docs/specs/team-library-registry]]"
  - "[[figma-bridge/docs/specs/change-feed]]"
  - "[[figma-bridge/docs/principles]]"
---

# Component Index

## Requirements

### Purpose
This spec defines the per-file component index: how an agent finds a local component fast in a
file with thousands of components, and how the index stays cached and current.

### Intent
1. `search_components` must return a bounded top-N result from a cached per-file index, scoped to
   one `fileKey`, with no re-scan of the document for each query.
2. The search must only match and return. It must apply no custom ranking, and the agent makes the
   final choice.
3. A search result must carry the index state (`warm`, `stale`, `building` or `cold`), so that the
   agent never reads an empty result as a file with no components.
4. The index must stay in agreement with the document. A change to a local component, also a
   change that the agent makes, must mark the index `stale` until the server re-projects it.
5. The on-disk cache must never serve records built for a different record shape or index
   configuration.
6. The index must hold only the local components of a file (`COMPONENT` and `COMPONENT_SET`),
   never instances.

## Design

This spec obeys [[figma-bridge/docs/principles|the principles]], **principle 4** for symmetry, **principles 9 and 10**
for honest capability and **principle 13** for bounded reads.
[[figma-bridge/docs/specs/tool-surface|tool-surface.md]] holds the authoritative tool contracts.
This spec defines the design those contracts absorb. The
[[figma-bridge/docs/specs/team-library-registry|Team-Library Registry]] layers on this engine. The
registry adds published-library search.

### Overview

Serves intent 1.

The agent reaches the right component fast in a file with thousands of components. The agent does
not re-scan the document for each query. The agent does not dump the catalog into context. A
per-file **component index** covers the file's local components. The index is cached,
searchable, and kept current.

### Scope

Serves intent 6.

**Covers:** the local component index: search, cache, and freshness.

**Does not cover:**
- **Team libraries.** The [[figma-bridge/docs/specs/team-library-registry|Team-Library Registry]]
  layers registered-library search on this engine.
- **Semantic / embedding search**, cross-file node copy, styles and variables indexes, and the
  content of the `context` field. The multi-file workspace foundation owns cross-file node copy. A
  separate plugin_data workstream owns the `context` field.

### File identity & integration

Serves intents 1 and 4. The addressing serves [[figma-bridge/docs/specs/overview|overview.md]] intents 5 and 6.

- **`figma.fileKey`** identifies each file. Figma exposes it only when the manifest sets
  `"enablePrivatePluginApi": true`. That flag is permitted here, because the Figma plugin is
  distributed by manifest import. Figma rejects the flag only on a Figma plugin published to
  the Community. `figma.root.id` is `"0:0"` for every file, and it is not a file identifier.
- Every tool takes a **`fileKey`**. It is the canonical file-identity param, one per call. The
  server keys the index and its cache by `fileKey`. A
  `fileKey` resolves to the Figma plugin connected for that file. The **multi-file workspace
  foundation** provides addressing for several files at one time. This subsystem integrates with that
  foundation through `fileKey`. [[figma-bridge/docs/specs/overview|overview.md]] owns the `fileKey`
  addressing model. [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] owns its wire
  envelope. This spec is a consumer of both.
- The index is built and read under the addressable file identity. That identity is the
  `synthKey` (`fileKey ?? channel`), which [[figma-bridge/docs/specs/overview|overview.md]] defines.
  The staleness push identifies its file the same way, so the invalidation key is the build key.
  An index built for a never-saved file uses its channel-derived key. The frame that marks that
  index stale reaches it under the same key. That is what makes an unsaved file's index
  invalidatable at all.

### Component taxonomy

Serves intent 6.

| Type | Definition |
|---|---|
| **Local component** | `COMPONENT` / `COMPONENT_SET` defined in this file — the indexed unit |
| **Instance** | a placed node whose main resolves to a local component (a use of a local component) or a remote one (evidence of external use, handled by the registry) |

The index holds local components. It does not hold instances, but an instance is how external
usage is detected (see the registry).

### The index

Serves intents 1 and 6.

#### Record

Serves intents 1 and 6.

```
{
  id:          string        // node id
  key:         string        // global component key
  name:        string
  type:        'COMPONENT' | 'COMPONENT_SET'
  page:        string        // containing page name
  source:      'local'       // the registry adds 'team-library'
  fileKey:     string        // the file this entry belongs to
  description?: string        // Figma component description
  variantAxes?: Record<string, string[]>
  signature:   string        // content digest of this record's projected definitions (see Cache)
  context?:    unknown        // reserved: plugin_data-derived context (separate workstream)
}
```

`key`, `id`, `fileKey` and `signature` are returned, but they are not primary search targets.
`name`, `description` and `context` are the primary search targets.

#### Search — `search_components`

Serves intents 1, 2 and 3.

- **Agent-only:** the tool matches and returns. The agent's LLM makes the final choice. There is no
  custom ranking. The result keeps the search library's default ordering.
- `search_components({ fileKey, query, type?, limit? })` → a bounded **top-N** (principle 13), scoped to
  `fileKey`. Matching is MiniSearch multi-field over name, description and context, with prefix
  and fuzzy. The agent searches again with a synonym if needed.
- The result is a bounded ranked set, not a paginated list. Ranking is per-query, so there is no
  stable position cursor. `search_components` therefore returns no `cursor`, unlike a Rule-A list
  read. A full set means "narrow the query," not "page again."
- The result carries an **index state**. That state is a deliberate extension of the list envelope,
  as `get_reactions` and `get_annotations` extend it with `warnings?`. The agent therefore never
  mistakes an empty result for "the file has no components":
  - `warm`. The index is current, and the results are authoritative.
  - `stale`. The file changed since the projection, and the results may lag. A refresh is in flight
    or pending.
  - `building`. The first projection is in progress.
  - `cold`. There is no index yet for this file, and the server started a build.

#### Cache

Serves intents 1 and 5.

Enumeration is cheap. `findAllWithCriteria` returns `{id, name, key}` without touching
property definitions. The **per-component projection** of property and variant definitions is the
cost. Two distinct digests keep the cache honest. Neither digest ever projects just to decide
whether to project:

- A **membership fingerprint** is a hash of the ordered `{id, name, key}` set. The cheap enumerate
  computes it. It detects an added, removed or renamed component, and it is the gate for reconcile.
- A per-component **content signature** is a digest of a component's projected definitions. Those
  definitions are property names, types, default values and variant axes. The projection computes
  the signature as a byproduct and stores it on the record. It detects whether a projected or
  re-projected component actually changed, so an unchanged component never churns the search index.

The server caches the projected records and keys them by `fileKey`. The serialized MiniSearch
index is the on-disk cache. A version stamp covers both the record shape and the index config, so
either change invalidates a stale cache. The store lives at
**`~/.figma-agent-bridge/component-index/<sanitizeKey(fileKey)>.json`**. `sanitizeKey` is the shared
path sanitizer that the Change Feed defines
([[figma-bridge/docs/specs/change-feed|change-feed.md]]). It returns a path segment with no
extension, and the caller appends the `.json`. The one function therefore serves both this file stem
and the change feed's sibling `changes/<sanitizeKey(fileKey)>/` directory name.

The `COMPONENT_INDEX_DIR` environment variable overrides the store directory. When set, it
replaces `~/.figma-agent-bridge/component-index/` wholesale. A test or any caller that wants an
isolated cache can therefore point the index at a throwaway location. The home directory stays
untouched.

#### Freshness

Serves intent 4. The own-write rule also serves [[figma-bridge/docs/specs/change-feed|change-feed.md]] intent 15.

The server builds the index once with a full projection. It then keeps the index current,
cheapest-mechanism-first:

- **Live staleness signal.** While connected, a `documentchange` listener marks the file's index
  `stale`. It marks the index when a `COMPONENT` or a `COMPONENT_SET` changes, and when a node
  within one changes. The signal is cheap and runs no projection. The server then re-projects the
  affected components, before the next search or eagerly debounced. `documentchange` is a nudge,
  not the source of truth. Its exact granularity is therefore not load-bearing. Correctness comes
  from re-projection. This path is `documentchange` → `index-stale` UI message →
  `document_changed` frame → `markStale(fileKey)`. The path is shared with the Change Feed
  ([[figma-bridge/docs/specs/change-feed|change-feed.md]]), which carries an all-types `changes[]`
  and `epoch` on the same frame. The shared path is therefore discriminated, not implicit. Frame
  arrival is not the staleness signal. `markStale` fires only when the frame's
  `params.indexStale === true`. The Figma plugin holds the `INDEX_STALE_TYPES` gate
  (`COMPONENT` / `COMPONENT_SET` / `INSTANCE`), and the sharing does not touch it. That gate is
  what computes the boolean. The Figma plugin holds it because the change feed consumes all change types,
  while the index re-projects only on a component edit. The flag is computed pre-filter, over the
  raw `documentchange` batch. The agent's own component writes therefore still mark the index
  stale, even though the change feed's self-write filter drops them from `changes[]`. Staleness is the
  index's agreement with the document, and the agent's writes change the document.
- Reconcile on connect. The server diffs a cheap membership enumerate against the cache. That
  diff re-projects added, removed and renamed components. One residual gap stays: a property-only edit
  made while the Figma plugin was closed. The live signal on reconnect closes that gap. An explicit
  `reindex` also closes it.
- **Mutation hooks.** A component-writing tool marks the affected entries `stale`. Those tools are
  `create_component`, `update_component`, `combine_variants` and delete. The entries are re-projected
  on the next read, not patched in place, because a tool's return omits some index fields.
- **`reindex`.** An explicit full rebuild.

### Tool surface

Serves intents 1 and 3.

Both tools take `fileKey` and obey `overview.md`'s `{error, code}` envelope.

| Tool | Contract | Error codes |
|---|---|---|
| `search_components` | `{fileKey, query, type?, limit?}` → `{results, indexState, truncated}` | `INVALID_PARAM` |
| `reindex` | `{fileKey}` → force a full rebuild → `{indexState, count}` | `INVALID_PARAM` |

- `search_components` is named to avoid a collision with the `search` node-finder (principle 4: one
  concept, one name). `get_components` is the underlying scan and projection primitive that feeds
  the index. `search_components` reads the index.
- `truncated: true` means that more components matched than `limit`. Refine the query. There is no
  cursor (see Search).

### Data flow

Serves intents 1 and 4.

```mermaid
flowchart TB
    subgraph Plugin["Figma plugin (per file, fileKey)"]
        DC["documentchange listener"]
        SC["get_components scan (projection)"]
    end
    subgraph Server["MCP server (per-file index)"]
        PROJ["cached records (membership-gated)"]
        MS["MiniSearch index = on-disk cache"]
    end
    SC -->|full / re-projection| PROJ
    DC -->|stale signal| PROJ
    PROJ --> MS
    MS -->|search_components: top-N, +indexState| Agent
    Agent -->|reindex / search_components| Server
```

### Design constraints

Serves intents 1 and 5.

Figma Plugin API facts that shape this design:

- `figma.fileKey` requires `enablePrivatePluginApi` in the manifest. It is the only stable
  per-file identifier. `figma.root.id` is `"0:0"` for every file.
- The subsystem operates under the Figma plugin's **full-document access**, not
  `documentAccess: 'dynamic-page'`. That access covers the synchronous document-wide
  `findAllWithCriteria` scans it builds on.
- A full `get_components` scan of a large file is on the order of hundreds of components, seconds,
  and tens of thousands of tokens. That cost is the reason the cache and the top-N search exist.
- Enumeration is cheap. Projection is expensive. The membership-gated cache is built around that
  cost split.

## Acceptance criteria

Run each command from the repository root. Each command passes when it exits 0.

- [ ] `(cd packages/server && bun test test/component-index/search-index.test.ts)` (intents 1 and 5).
- [ ] `(cd packages/server && bun test test/component-index/manager.test.ts)` (intents 1, 3, 4 and 5).
- [ ] `(cd packages/server && bun test test/component-index/store.test.ts)` (intent 5).
- [ ] `(cd packages/server && bun test test/component-index/record.test.ts)` (intent 6).
- [ ] `(cd packages/server && bun test test/tools/component-index.test.ts)` (intents 1 and 3).
- [ ] `(cd packages/server && bun test test/tools/document-changed.test.ts -t 'marks the index stale')` (intent 4).
- [ ] `search_components` returns the matches in the default MiniSearch order. The server adds no ranking step of its own (intent 2).
