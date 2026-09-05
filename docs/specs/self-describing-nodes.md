---
title: Self-Describing Nodes — Naming, Description & Context
created: 2026-07-08T16:23:32+08:00
tags:
  - spec
  - figma-bridge
  - context
  - naming
type: spec
related:
  - "[[figma-bridge/docs/specs/tool-surface]]"
  - "[[figma-bridge/docs/specs/expression-formats]]"
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/reference/api-coverage]]"
---

# Self-Describing Nodes — Naming, Description & Context

## Purpose

A Figma design should explain itself. This spec adds **three legibility surfaces**. An agent, or a
human who opens the file, can then understand what any node is and how to treat it. The read they
already do carries all of it, with no second call:

| Surface | Visibility | Applies to | Mechanism |
|---|---|---|---|
| **Name** | Visible (layer panel) | Every node | `node.name` — skill discipline + reviewer audit |
| **Description** | Visible (assets panel) | Component / component-set / style | `node.description` — surfaced on the asset reads |
| **Context** | Hidden (structured note) | Any node | A round-trippable `NodeSpec` field, stored in shared `pluginData` |

Naming is the visible label. Context is the hidden structured intent that travels with the node.
Description is the visible rationale on reusable assets. Together a node carries a single,
non-contradictory story.

## Motivation — the current gaps

1. **`pluginData` is wired, but no read returns it.** `get_plugin_data` and `set_plugin_data` work
   end-to-end. No general read returns a node's `pluginData`. `JSON_REST_V1` omits it. An agent
   must therefore make a second call per node to learn that node's context. This spec removes that
   second call.
2. **`description` is write-only.** `create_component`, `update_component` and the style tools write
   it. No read returns it. `get_components` returns only `{id, name, key, type, page, …}`. The
   human-facing docs that already exist are invisible to agents.
3. **Default names.** Nodes ship as `Frame 12` or `Rectangle 3`. Such a name leaves the layer panel
   unreadable.

## Principle alignment

No principle changes. This spec is consistent with `docs/principles.md`:

- **T1: clean symmetric facade.** Context reuses the existing `get_plugin_data` and
  `set_plugin_data` pair for low-level access. `context` also appears as a `NodeSpec` field. Its
  write side is `create_node` and `update_node`. Every editable concept uses that same round-trip
  anchor. This spec adds no rival "context" tool and no new command.
- **T2: round-trip fidelity.** `context` round-trips. `get_node` returns it, and `create_node` and
  `update_node` write it. A read-modify-write or a clone therefore preserves it. It also survives a
  Figma clone or duplicate natively, because `pluginData` travels with the node. There is one
  bounded exception. A value above the 2 KB cap reaches the reserved key by two paths only. One
  path is the raw `set_plugin_data` escape hatch. The other path is external tooling. The store is shared. Such
  a value is a declared read-only, non-round-trippable state (see *Size*), not a silent gap.
  `description` round-trips through its own twins. `get_components` pairs with `create_component`
  and `update_component`. `get_styles` pairs with `create_styles` and `update_styles`. D5 documents
  that read-many/write-one naming pair.
- **T3: node view vs edit formats.** `context` is a `NodeSpec` field, so the full value appears in
  the edit form. `get_node` and `get_nodes` carry that form, and it round-trips. The view and list
  readers are `inspect`, `search` and `get_components`. Each one returns a compact, read-only
  `contextSummary`, the frontmatter slice, under a distinct field name. A consumer can therefore
  never mistake a summary for the round-trippable value, and never write it back as that value. The
  asset reads carry `description` read-only, and its twins write it.
- **T4: token efficiency.** Only the fidelity readers carry the full `context`. Those readers are
  `get_node` and `get_nodes`. The 2 KB per-field cap bounds it. Every view and list reader carries
  only `contextSummary`. Those readers are `inspect`, `search` and `get_components`.
  `CONTEXT_SUMMARY_MAX_BYTES` caps `contextSummary` itself. No reader ever inlines an unbounded
  per-node value.
- **T6: possible + useful, no opinions.** Context is data. The generic `set_plugin_data` stays
  unopinionated. It validates against Figma's real limit only. The 2 KB cap validates the typed
  `context` field. It is not an opinion that a generic tool holds.
- **T7: honest capability.** `create_node` and `update_node` refuse an oversized `context` with a
  clean structured error. The escape hatch is the only path to an over-cap value. The fidelity
  readers return such a value faithfully. The same refusal on write-back reports honestly that the
  value does not round-trip. Nothing truncates the value in silence. On the rare node types that do
  not support `pluginData`, the write degrades with a warning instead of throwing.
- **T8: one expression grammar.** `context` is a `NodeSpec` node-struct metadata field. It is a
  field, not an atom. Landing it adds it to `expression-formats.md`'s node struct as a
  round-tripping field. See *Sibling specs*.
- **T10: bounded by default.** `depth` and the 2 KB per-field cap bound the fidelity reads. Its
  budget bounds `inspect`. Their `limit` bounds `search` and `get_components`. `contextSummary`
  keeps the per-entry cost small.
- **P1: what ships vs what the user customizes.** The size cap is data validation. Naming
  discipline means that an agent names every node meaningfully at creation. That discipline and the
  basic component-first and design-system-first workflow ship as the professional floor in
  `figma-design`. The concrete naming convention is a user preference in `figma-bridge-prefs`, not a
  single shipped bucket. That convention holds PascalCase, the `/` taxonomy and the semantic-text
  rules. Any stricter-than-basic standard is a user preference too. See
  [[figma-bridge/docs/specs/customization|customization.md]]. What to record as context stays
  advisory skill-layer convention. The markdown structure stays advisory too. That structure holds
  the required `purpose`, the `status` enum and the fixed sections. The server validates neither one.
- **B2: versioned and compatible.** An optional `NodeSpec` field and `description` on the asset
  reads are additive and backward-compatible. This spec adds no new command. It reuses
  `get_plugin_data` and `set_plugin_data` verbatim.

---

## Surface 1 — Naming

Naming is entirely plugin-layer. The tools already accept `name` on every create. This surface adds
no code, no tool and no version bump. The `figma-design` skill holds the rules. The `figma-reviewer`
agent holds the audit. The design facts:

- **Discipline, not tooling.** Agents name every node meaningfully at creation. No server-side rule
  requires it. The basic naming discipline is that same rule: name every node meaningfully. That
  discipline and the component-first practice ship as the professional floor in the `figma-design`
  skill. The concrete convention is a user preference in `figma-bridge-prefs`, not a shipped
  default. It holds descriptive PascalCase or Title-Case layer names. It holds a mandatory `/`
  taxonomy for components, such as `Button/Primary` and `Icon/Chevron`. It holds semantic names for
  structural text. See [[figma-bridge/docs/specs/customization|customization.md]]. This spec
  duplicates neither one here.
- **Auditing.** The `figma-reviewer` agent reports a name that is blank, that is whitespace-only, or
  that matches the default-name heuristic
  (`^(Frame|Group|Rectangle|Ellipse|Line|Polygon|Star|Vector|Component|Component Set|Instance|Slice|Image|Section|Boolean|Union|Subtract|Intersect|Exclude)(\s+\d+)?$`).
  That report is the basic floor. A report on a component that lacks a `/` taxonomy is a stricter
  naming standard. It applies only when `figma-bridge-prefs` opts into it. See
  [[figma-bridge/docs/specs/customization|customization.md]]. **Variant children** are exempt from
  the taxonomy check. A variant child's name holds `=`, for example `Size=Lg, State=Hover`. Text
  nodes are exempt from the "matches type" rule. Their name may legitimately equal their content.
  The agent reports a blank text-node name only.
- **Bounded enumeration.** The audit searches for offenders with `search`. It passes `match.regex`
  as the default-name pattern. That filter runs server-side, pages by cursor and stays T10-bounded.
  The audit then repairs the name through `update_node` and batches the calls through `batch`. The
  name-to-context agreement check is a skill-layer judgment, not a server rule. A good name should
  not contradict `context.role`.

---

## Surface 2 — Description

This surface closes the write-only asymmetry. `description` is already writable. The reads that
enumerate the assets that hold it return it too:

- **`get_components`.** Each component entry and component-set entry gains a `description` field.
- **`get_styles`.** Each style entry gains a `description` field.
- Both round-trip through their existing write twins, `update_component` and `update_styles`. The
  read side is therefore purely additive. It adds no new write path.
- `get_node` and `inspect` do not carry `description`. The component tools and the style tools
  write it, and `update_node` does not. The asset reads therefore keep it, and the generic node
  readers keep their round-trip.
- Variables are excluded. A variable is not a node. Figma's API holds `Variable.description`, not
  `node.description`. The variable tools also do not write it today. A variable stays out of scope
  here.
- The read omits the field when the asset has no description. It never returns null or an empty
  value.

---

## Surface 3 — Context

### What it is

`context` is a round-trippable `NodeSpec` **metadata field**. It holds a markdown note. That note
holds the non-derivable intent a structural read can't give: purpose, role, status, constraints and
links. An agent writes it when it creates or updates a node. The node reads return it.

### Storage

The field is a **facade over shared `pluginData`**. A reserved shared namespace and key hold it.
Shared constants define both once:

- `CONTEXT_NS = "figmabridge"`. It is a dedicated constant. It is not `APP_NAME`, which is scoped,
  hyphenated and tied to packaging.
- `CONTEXT_KEY = "context"`

The namespace is shared, not private, so the value is REST-readable and reachable by other tooling.
`get_node` reads `getSharedPluginData(CONTEXT_NS, CONTEXT_KEY)`. `create_node` and `update_node`
write it with `setSharedPluginData`.

### Writing

- **Primary path: the `NodeSpec` field.** `create_node({…, context})` and
  `update_node(id, {context})` write it. `context` is part of the `NodeSpec`. It therefore travels
  through anything that round-trips a spec too, such as `create_tree` nodes and clones.
- **Update semantics.** On `update_node`, an omitted `context` leaves the stored value untouched.
  That call is a partial update. A supplied empty or whitespace-only `context` clears the reserved
  key. This matches `set_plugin_data`'s empty-string-clears rule. A stored empty value and an absent
  one are therefore indistinguishable. That is why the reads omit both.
- **Escape hatch: `set_plugin_data`.** The generic low-level tool can still write the reserved key
  directly. It stays unopinionated. It validates against Figma's real per-entry limit only. It can
  write a value above the 2 KB cap. The *Size* section declares such a value read-only. The
  `figma-reviewer` audit catches oversized or malformed context that this path wrote.

### Reading (surfacing)

| Read | Field returned | Content | Why |
|---|---|---|---|
| `get_node` / `get_nodes` | `context` | **Full** verbatim markdown | Fidelity readers. Round-trip requires the whole value. `depth` and the 2 KB cap bound it |
| `inspect` | `contextSummary` | frontmatter slice | View reader — answers "what is this?" at a glance, within the existing budget |
| `search` | `contextSummary` | frontmatter slice | List reader (limit 50) — must not inline the full value |
| `get_components` | `contextSummary` (+ `description`) | frontmatter slice | Browsing components; bounded by the `limit` |

- **Two distinct fields, never confused.** The fidelity readers return the full, round-trippable
  value as `context`. The view and list readers return only `contextSummary`. That field is a
  read-only frontmatter slice under a different name. A consumer therefore can't accidentally write
  a truncated summary back through `update_node`. A focused `get_node` reaches the full body of
  `## Constraints`, `## Links` and `## Notes`.
- **Summary extraction.** `contextSummary` is the inner text of a frontmatter block. That inner
  text lies between the fences and holds no fence line. A leading `---\n` anchored at byte 0 opens
  the block. The server tolerates a `\r\n` CRLF. The next line-anchored `^---$` closes the block. A
  `---` thematic break in the body therefore never acts as the closing fence. A fenced `---` in the
  body never acts as it either. The server then caps the text at `CONTEXT_SUMMARY_MAX_BYTES` and
  adds a `…` marker. The read omits `contextSummary` when the value has no leading frontmatter. The
  read omits it too when an opening fence has no closing `^---$`. `get_node` still reaches the full
  value. The server derives `contextSummary`, and the `fields` and `profile` projection does not
  reach it.
- The reads omit `context`, `contextSummary` and `description` when the value is absent or empty.
  They never return null or an empty value.
- In `inspect`'s atom-per-leaf view, `contextSummary` renders as a YAML block scalar.

### Format

The format is markdown: frontmatter scalars and fixed body sections. Every field is optional except
`purpose`.

| Field | Placement | Job | Req? |
|---|---|---|---|
| `purpose` | frontmatter | What it is and what it's *for* | ✅ by convention¹ |
| `role` | frontmatter | Design-system taxonomy label (`button/primary`) | – |
| `status` | frontmatter | `draft` \| `stable` \| `deprecated` (default `stable`) | – |
| `updated` | frontmatter | Provenance: who wrote it + when (`agent · 2026-07-08`) | – |
| `## Constraints` | body | Invariants to respect when editing | – |
| `## Links` | body | Source-of-truth pointers (`linear:ENG-1234`) | – |
| `## Notes` | body | Free prose — anything the fields don't capture | – |

¹ Convention requires `purpose`, and the skill teaches it. The server does not validate it. The
server validates the size cap only (see *Size*). This spec deliberately excludes the following, to
avoid a second description of the node. It excludes bindings. Structural reads already return the
bound variables. It excludes per-instance override lists too. Use `## Notes` for them.

**Canonical example:**

```markdown
---
purpose: Primary checkout CTA — sole entry to checkout
role: button/primary
status: stable
updated: agent · 2026-07-08
---
## Constraints
Token-bound (do not restyle) · text localized · width fluid

## Links
linear:ENG-1234 · pr:#456

## Notes
Visually dominant by design; only one primary per screen.
```

The store holds the value verbatim, and the reads return it verbatim. The server never parses the
fields. Parsing is skill-layer.

### Size

- **Hard cap, 2 KB.** `CONTEXT_MAX_BYTES = 2048` is a shared constant, counted in UTF-8 bytes. The
  server validates the `context` `NodeSpec` field against it wherever a caller writes a spec. That
  covers `create_node`, `update_node` and `create_tree`. The write refuses an oversized value
  with a clean, actionable error, for example
  `context is 3140 bytes; limit is 2048 — trim the body or move detail behind a Links entry`. The
  write does not let Figma throw. The cap is field validation, so it is not an opinion that the
  generic `set_plugin_data` holds. The cap is a read-cost bound. Every node read carries context, so
  a bound on write size bounds read cost. That is why the cap is far below Figma's real per-entry
  limit.
- **Summary cap: `CONTEXT_SUMMARY_MAX_BYTES` = 512.** The count is in UTF-8 bytes. The server
  truncates the derived `contextSummary` on `inspect`, `search` and `get_components` to that size
  and adds a `…` marker. Those list and tree reads therefore stay bounded even when the underlying
  `context` is over-cap through the escape hatch. Those reads return `description` in full. It is
  the field's canonical read. The read's `limit` bounds it.
- Over-cap `context` is read-only (a declared T7 asymmetry). The store is shared, so a value
  above 2 KB can still reach the reserved key. It arrives through the raw `set_plugin_data` escape
  hatch or through external tooling. We cannot gate those paths. Such a value is read-only. The
  fidelity readers return it faithfully. The server refuses a naive full-spec write-back through
  `create_node` or `update_node` with the clean size error. The agent proceeds in one of two ways.
  It omits `context`, which preserves the stored value, per *Writing*. It trims `context` to ≤ 2 KB.
  This is the one declared break in the round-trip promise (T2), not a silent one.
- **Soft target, ~1 KB or ~600 chars.** The `figma-design` skill teaches it. Context is "one
  screen's worth of *why*". A value near the cap means you write docs, so add a link instead.
- The markdown structure is advisory skill convention. That structure holds the required `purpose`,
  the `status` enum and the fixed sections. The server validates size only, and it stores the raw
  string. The reads synthesize no defaults.

### Mechanism (design constraints)

`context` is not part of Figma's standard node export. `JSON_REST_V1` omits `pluginData`. The
consequences:

- Merge and split at the Figma plugin. The read path reads the reserved key and attaches it. The
  write path calls `setSharedPluginData`. A downstream serializer cannot recover data the export
  never carried.
- Fidelity readers carry the full field for free. Projection returns the node unchanged when the
  caller passes no `profile` or `fields` selector. That is an identity projection. The full
  `context` field therefore appears on `get_node` and `get_nodes` as soon as it is on the `NodeSpec`
  type. It belongs in `PROFILES.full` for one reason only: a caller who narrows to `profile:"full"`
  must still receive it.
- View and list readers override to the summary. `inspect` and `search` use the same node
  serialization. Both must replace the full `context` with the `contextSummary` slice. The identity
  carry then does not leak the full value onto these bounded readers. `get_components` builds its
  entries without the node export. It therefore needs an explicit per-entry read of
  `getSharedPluginData(CONTEXT_NS, CONTEXT_KEY)`, sliced to `contextSummary`. It reads the
  component's `.description` too. `get_styles` reads `.description` only. A style is not a node, so
  it has no `context`. The read's `limit` and the summary cap bound all of them. For `description`,
  its canonical full read bounds it.

---

## Sibling specs

This design amends two governed specs. The edits cascade when the feature lands. They describe
behavior that doesn't exist yet:

- **`expression-formats.md`.** Add `context` to the node struct as a round-tripping metadata field.
  It is a field, not an atom.
- **`tool-surface.md`.** Add `description` to the `get_components` and `get_styles` return shapes.
  Add `context` to the node-read contracts for the fidelity readers. Add the
  `CONTEXT_SUMMARY_MAX_BYTES`-capped `contextSummary` to those contracts for `inspect`, `search` and
  `get_components`. Add `context` to the `full` read profile. This adds no new warnings channel. The
  existing write-side refusal reports the over-cap state.
