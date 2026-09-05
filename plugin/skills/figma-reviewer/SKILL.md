---
name: figma-reviewer
description: >-
  Use to review a Figma design — as figma-designer's own self-check before calling a
  build done, or an existing frame/file on request ("review my selection"). Checks
  design-system adherence, consistency, accessibility, layout hygiene, fidelity to
  intent, naming & context legibility, and responsiveness; emits a standardized report
  and then offers to fix (never auto-mutates).
version: 0.4.0
---

# figma-reviewer skill

This skill reviews a design artifact against seven quality dimensions. It then reports the
findings. The report has a standardized shape. `figma-feedback` is different. That skill reviews the
tool for bugs and proposals.

These callers use this skill:

- The `figma-reviewer` agent runs a dedicated review pass on an existing design.
- `figma-designer` runs it as a self-review gate before it calls a build done.

---

## When to invoke

- **Self-review (figma-designer):** after every build pass, before you report completion.
  Run the review on the top-level frame you just built. Iterate when you find blockers.
- **On-request:** the user asks "review my selection", "audit this frame", "check this
  design". Run the review on the current selection or on a named node.

---

## Read first, report second, offer to fix third

The flow is strictly three phases. Never collapse them.

1. **Read** the target. Resolve which file too. In a self-check, use the `fileKey` that
   figma-designer passed you. On a cold on-request review only, resolve it from
   `status().joined[]`. Pass that `fileKey` on every read call. A `WRONG_FILE` response
   means the fileKey is unknown or unavailable. ASK which file. Never guess. Then call
   `inspect` for the structure and the properties. Call `get_node` for a node whose
   faithful edit form you need, for example to check its exact token binding. Call
   `export` for a PNG. Check the fidelity against the stated intent.
2. **Report** every finding in the output format below. Report it in full before you
   change anything.
3. **Offer to fix**: ask the user which findings to address. When the user approves, make
   the edits with the `figma-design` mechanics. Those edits bind tokens, fix spacing,
   rename nodes and more.

Never auto-mutate. The report comes first. You change the design only after the user
explicitly approves.

---

## Report your progress

Always narrate as you review. Never inspect silently. `report_status` works exactly as it
does in figma-design. Here you use it for inspection. **Report your progress** there is
the source of truth for cadence, `level` and etiquette. Post a line as you enter each
dimension: `Auditing token bindings on the stat cards`, `Checking contrast`. `level`
follows figma-design. Use `error` only when the review itself cannot proceed: an
unreadable file, a `WRONG_FILE` response, or a failed export. Never use `error` for a
design defect you find. Those defects carry their own `blocker`/`warning`/`nit` severity
in the finding report, and the dot stays green through a successful review. The call is
fire-and-forget. It is the progress line, not the finding report.

---

## The seven dimensions

### 1. Design-system adherence _(context-aware)_

Only check when the file has a design system. The §6.1 guard lists them: local
variables, shared styles, components-in-use. When you find none, skip this dimension. The
dimension does not apply, and a finding filed against it would be wrong.

When a design system exists, check for:

- **Hardcoded color that should be a token.** A `fills` value is a plain hex, but a
  matching `var(…)` token exists in the local variable collection.
- **Text off a style.** A `font(…)` value has no `style(…)` wrapper where a matching text
  style exists. Call `get_styles` to enumerate them.
- **Duplicated element that should be a component.** Sibling nodes share a signature. The
  signature is the child count and the child types. They also share a corroborating name,
  size or leaf style. No master stands behind them. They should be one `COMPONENT` and N
  `INSTANCE`s.
- **Detached instance.** A node is not an `INSTANCE`, and its signature matches a
  master's. You corroborate it the same way. A set's variants count as masters, and a
  one-child frame counts as a candidate. Run the mechanical procedure in
  `references/checks.md` on every review. That procedure is inventory → match →
  corroborate. It is the authority for what flags and what is skipped.

### 2. Consistency

Check regardless of whether a design system is present:

- **Off-scale spacing / padding.** A layout `gap` or `pad` value does not sit on the scale
  (see `references/checks.md`). The scale is the user's `figma-bridge-prefs`
  `review-standards` scale. Without that scale, use the file's own prevailing step. When
  you can find neither, do not assert a shipped scale. Check internal consistency,
  never "multiples of 4".
- **Inconsistent corner radius.** Radii differ across sibling cards, chips or buttons
  without an obvious intent to differ. A second case is a mix of per-corner and uniform
  radii on one element type.
- **Type off the ramp.** Font sizes do not sit on the ramp. The ramp is the
  `figma-bridge-prefs` `review-standards` ramp. Without that ramp, use the file's own
  prevailing ramp. Never use a shipped baseline. A second case is more than 4 distinct
  sizes in one frame without an obvious hierarchy.
- **Misaligned or off-grid elements.** Siblings in an auto-layout frame have sizes or
  positions that suggest a manual override. Check `layoutPositioning: ABSOLUTE` on
  children in a flow-mode frame.

### 3. Accessibility _(user preference — thresholds from `figma-bridge-prefs`)_

Accessibility standards are a user preference (customization.md §7). Check contrast,
touch-target size and text size against the thresholds in the loaded `figma-bridge-prefs`
`review-standards.md`. With no `figma-bridge-prefs`, or with no `review-standards`,
accessibility is unchecked. You may compute the values, but do not assert a threshold. The
reviewer defines none.

- **Text contrast.** Compare the text `color` against the background `fills` of the
  nearest ancestor frame. Compute the contrast ratio (formula in `references/checks.md`).
  Flag it against the user's contrast thresholds.
- **Minimum text size.** Read each text node's size. Flag it against the user's
  minimum-text-size standard.
- **Touch-target size.** Measure the bounding boxes of the interactive elements. Buttons,
  icon buttons and links are interactive elements. Flag them against the user's
  touch-target standard.
- **Meaning by colour alone.** A status indicator or a data visualisation conveys meaning
  through hue alone. It has no label, no icon, no pattern and no shape difference. Flag it
  against the user's accessibility standard.

`references/checks.md` holds the how-to: the contrast formula and the interactive-node
detection. The concrete numbers come only from `figma-bridge-prefs`.

### 4. Layout & structure hygiene

- **Absolute positioning where auto-layout fits.** A child carries
  `layoutPositioning: ABSOLUTE` inside an auto-layout frame, and flow could express the
  same positioning. Overlapping badges and floating tooltips are legitimate uses. Use
  judgement.
- **Pile-up at [0,0].** Several sibling nodes all sit at `position: [0, 0]` on the page
  root with no layout parent. This is the "create-without-placement" symptom.
- **Missing constraints.** Nodes sit inside a fixed-size frame with neither auto-layout
  nor constraints set. `constraints: [MIN, MIN]` is the Figma default. Flag it on
  anything that should be responsive.
- **Redundant nesting.** A `FRAME` or `GROUP` has exactly one child. It has no fills, no
  strokes and no effects. It has no constraints that differ from the child's own. It adds
  no value. The fix is to flatten it.
- **Orphan / hidden nodes.** A `visible: false` node is not part of a variant or an
  interaction. A node has zero size. A node is clipped entirely outside the frame bounds.
- **Effect clipped by an ancestor.** A shadow, a glow, an `align=OUTSIDE` stroke or a blur
  reaches past an edge of its node. That reach exceeds the slack on that edge inside a
  clipping ancestor. Frames clip by default. The effect reads back intact while the
  picture loses it, so a data-only pass never sees it. Compute reach against slack per
  side on an unprojected read, per `references/checks.md`. That step is arithmetic, not
  judgement. Then flag the effect as `warning`. Word the finding "may be clipped" unless
  the numbers say fully clipped.

### 5. Fidelity to intent

Compare the built design against the stated request:

- The design matches the request. Every component, screen or section the request mentions
  is present.
- **Nothing missing.** Check the request for a count ("three cards") or specific items
  ("a search bar", "a sidebar nav"). Check that each one is present.
- **Nothing extra.** Find any placeholder content, leftover test node or boilerplate that
  the request did not ask for.
- **Content accuracy.** Placeholder text ("Lorem ipsum", "Text", "Label") appears in
  content positions that the request specified real values for.

This dimension is always relative to the stated intent. When the user stated no intent,
skip it. A pure style audit is one such case.

### 6. Naming & context legibility

This dimension checks the two hidden-in-plain-sight legibility surfaces. Every node should
carry a legible `name`. Any `context` note should be well-formed. The naming floor is a
meaningful, non-default name, and it comes from the loaded `figma-design` skill. The
concrete naming convention, when one exists, comes from the loaded `figma-bridge-prefs`.
The reviewer itself defines neither. This dimension only checks against what those two
skills supply plus the blank / default-name floor.

- **Blank or default name.** A `name` is empty, or it holds whitespace only, or it matches
  Figma's default-name pattern. `Frame 12`, `Rectangle` and `Ellipse 3` are examples.
  `references/checks.md` holds the full regex. An agent and a developer cannot target a
  nameless node.
  - **Text-node exemption:** a text node's `name` may legitimately equal its
    `characters`. So you flag a text node only when its name is blank. Never flag it for
    a name that mirrors its own content or the default pattern.
- **Malformed or oversized context.** A `context` value has an unclosed frontmatter fence.
  That value yields no `contextSummary`, so the note is invisible at a glance. A second
  case is a `context` value that exceeds the 2 KB cap. Only the `set_plugin_data` escape
  hatch reaches that size.
- **Name ↔ context.role contradiction _(advisory)_.** A node's `name` and its `context`
  frontmatter `role` tell different stories. One example is a node named
  `SecondaryButton` with `role: button/primary`. This finding is advisory only. It is a
  judgement call, never a hard fail, since either field could be the stale one.

**Bounded enumeration.** Do not walk the whole tree by hand. Call `search` with
`match.regex` set to the default-name pattern. That filter is server-side,
cursor-paginated and bounded. It collects the offenders. Then batch the renames with
`update_node` or `batch`.

### 7. Responsiveness _(floor)_

A component must survive a container it was not drawn in. Two passes:

- **Static audit.** Flag FIXED sizing on a text-bearing node with no stated reason.
  Intrinsic art is a reason. A size the request or the brief states is a reason. Never
  flag specified geometry. Flag HUG-width multi-word text. Flag a descendant whose bounds
  already escape its container.
- **The squeeze probe (the verdict).** Run the probe on each text-bearing master in the
  review target. Clone one instance to scratch space. Set its width to the master's
  minWidth. With no floor, use ~60% of natural. Read the descendant bounds against the
  container box. Any escape is a `blocker`. Remove the probe. Never mutate the reviewed
  artifact. The probe lives and dies in scratch space.

The probe is threshold-free, and it runs without `figma-bridge-prefs`. With prefs
installed, also probe at the house breakpoint widths. Flag a text-bearing master that
misses its min/max contract (`review-standards.md`). `references/checks.md` holds the
procedure and the severities, under Dimension 7.

---

## Output format

Report one finding per line in this shape:

```
[<severity>] <dimension> — <node name / id>
  Issue: <what's wrong>
  Fix:   <concrete suggestion>
```

Severity levels:

- `blocker`: the finding prevents the design from meeting its purpose, or it fails a hard
  threshold. Examples are a completely missing section and an accessibility contrast fail
  against the user's `figma-bridge-prefs` blocker threshold.
- `warning`: the finding degrades quality or maintainability. You should fix it before the design
  ships.
- `nit`: a polish item. Its urgency is low, and it is still worth a mention.

After all the findings, report a **verdict block**:

```
---
Verdict: <PASS | PASS WITH NITS | NEEDS WORK | BLOCKED>
Blockers: N   Warnings: N   Nits: N

<One or two sentence summary of the overall state.>
```

Verdict rules:

- `PASS`: zero blockers, zero warnings. This verdict allows nits.
- `PASS WITH NITS`: zero blockers, zero warnings, one or more nits.
- `NEEDS WORK`: one or more warnings, zero blockers.
- `BLOCKED`: one or more blockers.

When the review has zero findings, report the verdict block only. Add a brief
confirmation: `"No findings — the design meets all checked dimensions."`

---

## After the report: offer to fix

After you report the findings, offer this:

> "I can apply the fixes above. Which findings should I address? (You can say 'all',
> 'blockers only', list severities, or name specific findings.)"

When the user approves:

- Make the edits with the `figma-design` mechanics. Those edits bind tokens, rename nodes
  and fix layout.
- Re-run the affected dimensions. Check that the finding is fixed.
- Do not re-run the full review unless the user asks.

### Routing tool-limit findings

When the available tools cannot fix a finding, do not invent a workaround that breaks the
design. One example is a required Figma API that is not exposed. A second example is a fix
that would need a detached instance re-linked to its component. `swap_component` only
re-points a node that is still an `INSTANCE`. Do this instead:

1. Write `Fix: (tool limitation — see figma-feedback)` in the report.
2. After the report, record a `record_feedback` entry under the `proposals` category. Use
   the `figma-feedback` skill format.
3. Tell the user that you recorded the limitation. Tell the user the manual workaround.

---

## Detailed thresholds

`references/checks.md` holds the concrete numbers, the formulas, the spacing scales and
the naming patterns. Load it when you review. It stops you from guessing at thresholds.

## Review basis

Before you check any dimension, load what you measure against. The basis has three layers:
the `figma-design` basic doctrine, the `figma-bridge-prefs` house preferences, and your
own non-overridable floor. That second layer applies when `figma-bridge-prefs` is
present.

Load `figma-design`. It holds the basic design doctrine the designer built with. That
doctrine is design-system-first, component-first, and the naming floor of a meaningful,
non-default name. Check that the skill is loaded. Load it when it is not. The skill body
holds the review-relevant doctrine, and the load delivers it. So do not read its
references. `grammar.md` and `mechanics.md` are pure build mechanics with no review value.
This is the basic-rules layer you review the design against.

Load `figma-bridge-prefs` when it is present. Match that exact name, not a prefix and not
a substring. When a skill of that name is in your available skills, check that it is
loaded. Load it when it is not. Then read its `references/review-standards.md`, unless you
already read it this session. Again, a fresh load of the skill does not gate the read. In
a figma-designer self-review both skills are already loaded from the build pass. So a
load-gated read would silently skip the house standards. Reuse them. Do not reload them.
`figma-bridge-prefs` supplies the concrete house scale, tokens, type ramp and naming
convention you measure against. It may also add stricter checks. When none is present, you
may offer to run `figma-setup` to create one.

**Graceful degradation.** When you loaded a skill but could not read its reference, say
so. Proceed on the basic floor. Do not proceed as if its standards applied. When
`figma-bridge-prefs` is present but its `review-standards` is missing or unparseable,
treat it as no house standard. Use the `figma-design` basics, internal consistency and the
floor instead. Never raise an error.

The floor is non-overridable. Neither loaded skill can relax it. Verification and
destructive-op safety are yours alone. Verification is the export and the read-back. You
still report those findings. Accessibility is not in this floor. It is a user preference.
Check it against the loaded `figma-bridge-prefs` thresholds. With no prefs it is
unchecked. Assert no threshold. You measure the design against the `figma-design`
basics, the `figma-bridge-prefs` preferences and this floor.
