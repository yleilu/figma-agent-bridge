---
title: figma-reviewer — Per-Dimension Checks & Thresholds
type: reference
---

# Per-Dimension Checks & Thresholds

Concrete numbers, formulas, and naming patterns for the `figma-reviewer` skill.
Load this file when you review a design. `SKILL.md` references it for every threshold.

---

## Dimension 1 — Design-system adherence

**Guard:** this dimension applies only when the file has a design system. Check
`get_variables` for the local variable collections. Check `get_styles` for the shared
styles. If both return empty results and `get_components` returns no shared library
components in use, skip this dimension entirely.

### Token matching

A fill color is **unhardcoded** when `inspect` returns `var(TokenName)#RRGGBB`. The
`var(…)` wrapper is proof the binding exists. A fill that reads as a bare `#RRGGBB` with
no wrapper is a candidate for a token check.

Read the field before you read the entry. A styled field is a **reference**, not
an array. `fills: style(Glass/Fill)[#141B2E99]` is the whole field owned by a paint
style. No entry inside those brackets carries a wrapper of its own. The style is
named once, outside. Those bare hexes are the style's own values, so a paint under
`style(…)[…]` is **bound**, never a candidate. You read entry by entry only in a genuine
array: `fills: [#141B2E99, var(surface/2)#141B2E]`.

To decide whether to flag it:

1. Call `get_variables`. Scan the local color collection for the same hex value.
2. If you find a match → `warning`. The node uses a hardcoded value where a token
   exists and should be bound.
3. No match, but the value is clearly part of the palette (many nodes reuse it) →
   `nit`: hardcoded value that could become a token.
4. One-off, decorative, or intentionally bespoke → skip.

An exact match is the highest-confidence hardcode there is. Its severity is `warning`,
never `nit`. The palette was right and the binding was skipped. An inline
`var(Name)#RRGGBB` write binds as it lands. So a bare value equal to a token is a skipped
binding, not a tool limit.

Measure the rate. Do not just list the offenders. The summary finding states the measured
binding rate as `N of M token-valued paints are bound`. When more than 25% of the target's
token-valued paints carry no wrapper, that finding is a blocker, not a warning. A
systematic binding miss defeats the design system while it looks correct. Two builds
proved it invisible to every visual check. Below that rate, per-node findings carry
the severities above. A style or token the BUILD ITSELF defined and applied to zero
nodes is a `blocker` on its own. That is self-inconsistency, and it needs no house number.

### Spacing tokens

Spacing binds and reads back like a paint does. `layout.gap` carries a `var()` wrapper
when it is bound. The GRID spellings `rowGap` and `colGap` carry it too. Each of the four
`layout.pad` sides carries it too: `gap: var(space/8)8`,
`pad: [var(space/16)16, 16, …]`. `pad` binds per side, by position. So one bound side
beside three literals is a real and reportable state, not a read artefact.

So a bare number is evidence, the same way a bare hex is. It means the value is unbound.
It does not mean the binding is invisible. Run the sweep when the file has a spacing
collection. Scan `get_variables` for the value. A bare `gap` or `pad` side equal to a
spacing token is a skipped binding → `warning`. A bare value on the scale that matches no
token → `nit`. Measure this rate too when the file has a spacing collection at all.
`N of M spacing values are bound` says more than a list of frames.

### Style matching

A text node is **on-style** when `inspect` returns `style(Style/Name)font(…)`. A bare
`font(…)` with no `style(…)` wrapper is a candidate for a style check.

To decide:

1. Call `get_styles` with the filter `type: 'text'`. The categories are lowercase:
   `paint`, `text`, `effect` and `grid`.
2. Compare the node's `font(Family, Weight, Size){lh=…}` against each style's font
   atom. If a match exists (same family + weight + size, lh within 2 px) → `warning`.
3. Near-match (same family, different weight or ±2 px size) → `nit`.

The other four slots are on-style at the field, not the entry. `fills`, `strokes`,
`effects` and `grids` each read as the scalar reference when a style owns them:
`effects: style(AB/Blur)[bg-blur(24)]`. They read as a plain array when nothing owns
them. So you check the shape of the field. A `style(…)` head means on-style.
An array means a candidate. Compare a candidate array against `get_styles` of the
matching category (`paint`, `effect` or `grid`) the same way.

### Component detection

The duplicate check is mechanical. Run this on every review, not on suspicion.

A node's **signature** is its child count plus the types of its first-level children,
sorted: `1 · [TEXT]`, `3 · [FRAME, TEXT, TEXT]`. A leaf's signature is `0 · []`.

**1. Inventory the real masters (two reads).** `get_components` enumerates components and
sets. It never enumerates a set's variant children. It is bounded, and `limit` defaults
to 100. So page it with the returned `cursor` while `truncated` is true. Or report that
you checked the first N. Collect every `COMPONENT` and `COMPONENT_SET` id. Then read them
all in one batch:

```json
{
  "nodeIds": ["<componentId>", "<componentSetId>", "…"],
  "depth": 2,
  "fields": ["id", "name", "type", "size", "children"]
}
```

`depth: 2` is what makes a variant set legible. A set's children are its variants. So
depth 1 would return `[COMPONENT, COMPONENT]`, an anatomy of nothing. At depth 2 each
variant's own children come back. The projection applies to the top-level node only, so
those children arrive with their `fills` and `text` intact. That is what step 3
needs. A set contributes one inventory entry per variant child. The variants are the
real masters. Each entry is `{name, signature, size, first-level child descriptors}`, and
it uses the set's name for a variant.

**2. Signature-match the target.** For every node in the target that is not an `INSTANCE`
and not a descendant of one, compute its signature. Then match it against the inventory.
**No type filter and no child-count floor.** A one-child `FRAME` duplicating a `Button`
master is exactly the case this check exists for. A bare `TEXT` duplicating a `Chip`
master is too.

**3. Corroborate before flagging.** A signature alone never flags. `2 · [TEXT, TEXT]` is
every card header in the file. Flag only when the signature matches and at least one of
these holds:

- **Name affinity.** The candidate's name, or its parent's, shares a ≥ 4-character
  case-insensitive stem with the master's name. Compare the segment before `/` or `=`.
- **Size affinity.** Both dimensions sit within ±10% of the master's, or within ±4 px,
  whichever is larger.
- **Leaf affinity.** Child for child, in order, the candidate's first-level children match
  the master's on type. They also match on the atom that carries their look. That atom is
  `text.font` for a TEXT child, and the first `fills` entry otherwise. When a paint style owns
  `fills`, the atom is the reference the whole field is: `fills: style(Glass/Fill)[…]`.
  That reference is the stronger match of the two.

All three come from reads you already have, and each one fails independently of the
signature. A copy inherits the master's wording, its geometry, or its paint. A coincidence
of shape inherits none of them.

**Ambiguity guard.** A signature that matches ≥ 3 different masters is generic. Skip
that candidate whatever the corroborators say.

Findings:

- Signature + ≥ 1 corroborator on a non-`INSTANCE` node → `warning`: detached or duplicated
  element. Name the master it matches and the corroborator that fired.
- ≥ 2 siblings sharing a signature and a corroborator with no master matching →
  `warning`: component candidate.

Skip what the design says is deliberate. A candidate whose `context` (`purpose` or
`role`) declares a different role from the master's is a look-alike, not a copy. A
candidate whose name declares that role is a look-alike too. Signature + corroborator is
strong evidence, never proof. Report what matched and let the user judge.

### The block litmus (Q0) and the census gate

Every direct child of a screen's content region, the `block/*` class,
must read back `type: INSTANCE`. A block-level FRAME with no master is a
`warning` naming Q0 (`figma-design` components.md §2). Blocks are
components even at one occurrence.

**The census gate (S49).** A build that created components MUST carry the
census artifact. That artifact is the `context` note on the design-system
page. The note holds the pass-1 decision table. Missing on any build with
≥1 created master → `blocker`. This was a nit. Two consecutive full builds
skipped the census, and both structural fails traced to it. A single-screen
edit task that created no masters is exempt.

---

## Dimension 2 — Consistency

### Spacing scale

Preferred: use the project's spacing variable collection if one exists. Search
`get_variables` for a collection named `Spacing`, `Space`, or `Scale`. Extract the
values. Treat them as the canonical scale.

The concrete house spacing scale is a user preference. When a `figma-bridge-prefs`
skill is installed, use its `references/review-standards.md` scale. Absent it, do not
assert a shipped scale. Never error. Do the same when `figma-bridge-prefs` is
present but its `review-standards` is missing or unparseable. Use internal consistency
instead. Flag spacing that is inconsistent with the file's own prevailing step. That step
is the value used most across siblings. See `docs/specs/customization.md` §11 in the repo
(not shipped) (principle 14).

Severity:

- Off-scale by 1–3 px (rounding slip) → `nit`
- Off-scale by ≥ 4 px (likely deliberate non-scale value) → `warning`
- Off-scale in a prominent spacing (card padding, section gap) → `warning`

What to check:

- `layout.gap` on auto-layout frames
- `layout.pad` (each of top/right/bottom/left) on auto-layout frames
- `size` (width/height) on spacing/divider nodes

A bound value arrives wrapped, as `gap: var(space/8)8`. So read the number out of the
wrapper for the scale check. Treat the missing wrapper as its own finding under
**Dimension 1 → Spacing tokens**. A value on the scale but unbound is one problem. A
value bound to a token off the scale is another. They belong in different findings.

### Corner radius

Severity thresholds:

- Mixed radii across sibling elements of the same semantic type (e.g. cards)
  differing by > 2 px → `warning`
- A mix of per-corner (`[TL,TR,BR,BL]` tuple) and uniform (`N`) on the same element
  type without an obvious reason → `nit`

### Type scale

Extract all distinct font sizes from the frame with `inspect`. Flag if:

- Any size is not a member of the project's type-scale variable (if one exists).
- More than 4 distinct sizes in one frame without an obvious hierarchy → `warning`
- A size differs from the nearest scale step by 1–2 px → `nit` (likely a rounding error)

The concrete house type ramp is a user preference. When a `figma-bridge-prefs` skill
is installed, use its `references/review-standards.md` ramp as the target. Absent it, do
not assert a shipped list. Do the same when `review-standards` is missing or
unparseable. Check the frame's own prevailing ramp for consistency. Flag sizes that do
not sit on the ramp the file itself uses most. See `docs/specs/customization.md` §11 in
the repo (not shipped).

### Alignment

Flag `layoutPositioning: ABSOLUTE` on children of an auto-layout frame that are not
intentional overlays:

- A badge, tooltip, or floating action button overlapping another element → likely intentional.
- A regular content block sitting next to other flow children → `warning`: should be a
  flow child, not absolutely positioned.

---

## Dimension 3 — Accessibility

Accessibility is a user preference (`docs/specs/customization.md` §7 in the repo, not
shipped). The user's `figma-bridge-prefs` `references/review-standards.md` holds the
concrete standards: contrast ratios, minimum text size and touch-target size. This section
does not hold them. This section holds only the how-to: what to look at, and how to
compute contrast. Load the thresholds from the `figma-bridge-prefs` `review-standards`
before you flag anything. With no `figma-bridge-prefs` `review-standards`, accessibility
is **unchecked**. You may compute the ratios. But do not assert a threshold or fabricate
a shipped minimum. There is none.

### What to look at

- **Text contrast.** Compute the contrast ratio of text against its nearest background.
  The formula is below. When a style owns that field, the colour is inside `style(…)[…]`.
  Read the atoms in the brackets. Then flag against the user's contrast thresholds.
- **Minimum text size.** Read each text node's size. Then flag against the user's
  minimum-text-size standard.
- **Touch-target size.** Measure the bounding box of interactive nodes. Then flag against
  the user's touch-target standard. "Interactive" in Figma context: nodes named with verb
  patterns (`Button`, `Btn`, `CTA`, `Link`, `Toggle`, `Checkbox`, `Radio`, `Icon-*`). The
  term also covers nodes with `reactions` set.
- **Meaning by colour alone.** A status indicator or a data series that conveys state
  only through hue, with no accompanying text label, icon, or shape change. An example
  indicator is `type: ELLIPSE` or a solid `FRAME`. Flag against the user's accessibility
  standard. This affects users with colour-vision deficiency.

### Contrast ratio formula

Relative luminance of an sRGB color `(R, G, B)` where each channel is 0–255:

```
For each channel c in {R, G, B}:
  c_sRGB = c / 255
  if c_sRGB <= 0.04045:
    c_lin = c_sRGB / 12.92
  else:
    c_lin = ((c_sRGB + 0.055) / 1.055) ^ 2.4

L = 0.2126 * R_lin + 0.7152 * G_lin + 0.0722 * B_lin
```

Contrast ratio between foreground luminance `L1` and background luminance `L2`
(where `L1 >= L2`):

```
ratio = (L1 + 0.05) / (L2 + 0.05)
```

When the background is a gradient, use the darkest stop for light text. Use the
lightest stop for dark text. This is conservative: it flags if any stop fails.

When the text or background has `opacity < 1`, apply the opacity to the alpha channel
before computing luminance.

The user's `figma-bridge-prefs` `review-standards` assigns the severity of each finding
(blocker / warning / nit). The reviewer ships none.

---

## Dimension 4 — Layout & structure hygiene

The default-name audit moved to `Dimension 6 — Naming & context legibility`.

### Pile-up at [0,0]

Flag when ≥ 3 sibling nodes share `position: [0, 0]` at the page root and none of them
has an auto-layout parent. Severity: `warning`.

### Constraint defaults

Check `constraints: [MIN, MIN]` on nodes inside a fixed-size frame that has no
auto-layout (`layout.mode: NONE`). Those constraints are Figma's default. Flag when ≥ 2
sibling nodes in one frame all carry default constraints. That frame must appear to be a
responsive layout container, with a width ≥ 320 px, text and interactive elements.
Severity: `nit`.

### Redundant nesting

A node qualifies as redundant if all of:

- `type: FRAME` or `type: GROUP`
- Exactly one child
- `fills: []`, `strokes: []`, `effects: []` (no decoration)
- No named role (name matches a default-name pattern)
- The child's own constraints or layout mode would work the same without the wrapper

Severity: `nit`.

### Orphan / hidden nodes

| Case                                                         | Severity |
| ------------------------------------------------------------ | -------- |
| `visible: false` node not part of a component variant set    | `nit`    |
| Node with `size: [0, 0]` (zero-area)                         | `nit`    |
| Node positioned entirely outside the frame's clipping bounds | `nit`    |

### Clipped effects — reach vs slack

Frames clip by default. So an outward effect can be perfectly present in the data and
absent from the picture. The read-back returns the `effects` that were written, and an
ancestor clips them. This check is arithmetic. Compute it, do not judge it.

Read the target unprojected. `clipsContent` survives no narrowing profile at all.
`effects` survives only `profile: 'style'`. That profile carries no `clipsContent`, no
`size` and no `position`. So no one narrowed read holds the fields this check needs.
`inspect` applies its profile to every node in the tree. Under a narrowed read the walk
finds no clipping ancestors and silently reports nothing. Read with no `fields` and no
`profile`, or read with `profile: 'full'`.

Run it on every node carrying a `shadow(…)`, a `blur(…)`, or a
`stroke(…, {align=OUTSIDE})`. `inner-shadow(…)` and `bg-blur(…)` paint inside the
node's own area. Skip both.

`effects` has two read forms, and you compute reach from both. Unstyled, it is the
array of atoms: `effects: [shadow(0,8,24,#00000059), blur(4)]`. Styled, an effect
style owns the field. It is then one scalar reference that carries the list it resolves
to: `effects: style(Elevation/Card)[shadow(0,4,12,#0000001A)]`. Parse the brackets. Read
the atoms inside. A style's shadow paints exactly as far as a literal one. So the check
under-reports to zero on every design-system node when you skip the scalar form.
`strokes` and `fills` take the same two forms. The `stroke(…)` geometry atom is not
styleable, and it always reads as itself.

Skip anything rotated. A rotated node's `size` is its own unrotated width and height.
Its `position` is its bounding box's origin. So the two describe different rectangles,
and slack computed from them is fiction. A non-zero `rotation` on the node, or on any
ancestor in the walk, means no finding. The report holds one line instead. That line says
the clip check was skipped there, and the PNG is the only judge.

**1. Reach, per side.** How far the paint extends past each edge of the node's box.
The offset decides which edges pay:

```
shadow(x,y,r){spread=s}   →  left   max(0, −x + r + s)
                             right  max(0,  x + r + s)
                             top    max(0, −y + r + s)
                             bottom max(0,  y + r + s)
blur(r)                   →  r on all four sides
stroke(w,{align=OUTSIDE}) →  w on all four sides

reach[side] = the largest of those present on the node, side by side
```

**2. Slack, per side.** Take each ancestor that clips. A read returns `clipsContent` only
when it is `true`, so an absent field means that ancestor does not clip. Express the
node's box in that ancestor's coordinates. Sum the parent-relative `position`
values on the way up, then:

```
slack = [ left: x, top: y, right: W − (x + w), bottom: H − (y + h) ]
```

`[w,h]` is the node's `size`, `[W,H]` the ancestor's. Walk every clipping ancestor inside
the reviewed target. The read's root node carries an absolute canvas position, not a
parent-relative one. Start the sum below it, or subtract it. Without that, every node in
the tree reads as flush, and the check reports a tree-wide fiction.

**3. Compare, side by side.** Any side where `slack[side] < reach[side]` → `warning`.
Anchor the finding on the node that carries the effect. Its name or id fills the finding
header. Put the clipping ancestor, the side(s), and both numbers per side in `Issue:`.
`Fix:` is "give `<ancestor>` ≥ `<reach>` px of slack on `<side(s)>`". When that ancestor
exists only to group its children, `Fix:` is "set `clipsContent: false` on `<ancestor>`".

Two words the report has to keep honest:

- **"may be clipped", not "is invisible".** `reach` is an **upper bound**. A shadow
  fades across its blur radius, so the last pixels it loses can be imperceptible. Report
  the arithmetic as a suspicion. The export PNG is the proof.
- "fully clipped" is the stronger claim, and it needs the stronger test. `slack[side] ≤ 0`
  on every side the effect reaches (`reach[side] > 0`). The node is then flush with its
  ancestor, or outside it, all the way round. So nothing of the effect has anywhere to
  land. One flush side is a trimmed edge, not an invisible effect.

---

## Dimension 5 — Fidelity to intent

No fixed thresholds. This dimension is relative to the stated request. Checklist:

1. Parse the request for:
   - Named elements ("a sidebar", "three stat cards", "a search bar")
   - Counts ("four items", "two columns")
   - Specific content ("show the user's name", "use the primary button style")

2. Match against the built design:
   - For each named element: is it present? Is it in the right position relative to
     others (e.g. sidebar on the left, nav at the top)?
   - For each count: does the design match?
   - For each content spec: is real content shown, not placeholder?

3. Check for extras:
   - Placeholder nodes (`"Lorem ipsum"`, `"Placeholder"`, `"TODO"` in text content)
   - Test or debug frames not part of the design
   - Boilerplate from a template that was not part of the request

Severity:

- Missing a named section or feature → `blocker`
- Count mismatch (2 cards instead of 3) → `warning`
- Placeholder content in a real content slot → `warning`
- Minor extra elements not asked for → `nit`

---

## Dimension 6 — Naming & context legibility

### Default-name patterns

The canonical default-name regex (case-insensitive), matching Figma's auto-generated
names with or without a trailing number:

```
^(Frame|Group|Rectangle|Ellipse|Line|Polygon|Star|Vector|Component|Component Set|Instance|Slice|Image|Section|Boolean|Union|Subtract|Intersect|Exclude)(\s+\d+)?$
```

Feed this same pattern to `search` (`match.regex`) to enumerate offenders server-side,
cursor-paginated, instead of walking the tree. Always flag a name that is empty or
whitespace-only.

A sweep with a mistyped filter fails. It does not over-return. Every filter goes
inside `match`: `{scope, nodeId, match: {name, regex, type, …}}`. An unknown key,
at the top level or inside `match`, is `INVALID_PARAM` naming the key it refused. So
`search({name: 'Frame'})` and `search({match: {namee: 'Frame'}})` both stop the sweep
rather than answering with the whole scope. Trust a search's row count only from a call
that was accepted.

**Text-node exemption:** a text node (`type: TEXT`) may legitimately carry the name of
its own content. So flag a text node only when its name is blank or whitespace. Never
flag it for a name that matches its `characters` or the default pattern.

Severity:

- Root-level frames / page sections → `warning` (agents and developers target them by name)
- Component masters and variants → `warning`
- Blank name on any targetable node → `warning`
- Leaf content nodes inside a component → `nit`
- Purely decorative or structural helpers → `nit`

### Context well-formedness

The full `context` value is on `get_node`. The `contextSummary` slice is on `inspect`,
`search` and `get_components`. A malformed `context` yields no `contextSummary`, so the
note is silently invisible at a glance. That is worth flagging.

| Case                                                                                      | Severity                                           |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Frontmatter fence opened (`---`) but never closed                                         | `warning`                                          |
| `context` exceeds 2 KB (`CONTEXT_MAX_BYTES`; only via the `set_plugin_data` escape hatch) | `warning`                                          |
| Missing `purpose:` in the frontmatter                                                     | `nit` (advisory — convention, not server-enforced) |

### Name ↔ context.role agreement (advisory)

When a node carries both a `name` and a `context` `role`, they should tell the same
story. A node named `SecondaryButton` with `role: button/primary` is contradictory.
Always `nit` or advisory, never a hard fail, since either field could be the stale one.

---

## Dimension 7 — Responsiveness

**Floor dimension.** It runs with or without `figma-bridge-prefs`. The probe is
threshold-free: "nothing escapes" is binary.

### The intent escape (check first)

Never flag geometry the request or brief states. A stated width ("sidebar is 240",
"canvas is 1440") is a reason. Intrinsic art (icons, avatars, dots, plot frames) is a
reason too. The dimension finds unforced FIXED only. When you cannot tell whether the
request or brief stated a size, report the finding as advisory. Say the intent is
unresolved.

### Static audit

Read `sizing`, `minWidth`/`maxWidth`, and text width modes on the target:

- FIXED sizing on a text-bearing node with no stated reason → `warning`.
- HUG-width multi-word text (the content holds whitespace, the node's horizontal sizing
  is HUG, and a FILL/FIXED ancestor holds the node) → `warning`. This is the overflow
  mechanism.
- Long text without a maxWidth (single-line length beyond the house measure cap when
  prefs supply one, advisory without prefs) → `nit`.
- A descendant whose bounds already escape its container at authored size →
  `blocker`. It is broken before any resize.

### The squeeze probe (the verdict)

For each text-bearing master in the review target:

1. Clone one instance into scratch space. Never clone into the reviewed artifact.
2. Set the probe's width to the master's `minWidth`. With no floor, use ~60% of its
   natural width.
3. Read all descendant bounds against the probe's container box.
4. Any escape → `blocker` on the master. Name the escaping descendant and the
   overhang in px.
5. Remove the probe. The reviewed artifact is never mutated.

With `figma-bridge-prefs` installed, probe at each house breakpoint width from
`review-standards.md` too. Also flag a text-bearing master that carries no min/max
contract → `warning`. This one is prefs only. Never assert it without them.

---

## Quick-reference severity table

| Dimension        | Blocker                                                                                                                                    | Warning                                                           | Nit                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| DS adherence     | —                                                                                                                                          | Hardcoded color/text with matching token/style; detached instance | Near-match token candidate                                       |
| Consistency      | —                                                                                                                                          | Off-scale spacing ≥ 4 px; > 4 type sizes; misaligned block        | Off-scale ≤ 3 px; radius rounding; type size ±2 px               |
| Accessibility    | contrast / touch-target / text-size / colour-alone — severity per the user's `figma-bridge-prefs` thresholds (**unchecked** when no prefs) | —                                                                 | —                                                                |
| Layout hygiene   | —                                                                                                                                          | Pile-up at [0,0]; effect may be clipped (reach > slack on a side) | Redundant nesting; hidden nodes; default constraints             |
| Fidelity         | Missing named section or feature                                                                                                           | Count mismatch; placeholder content                               | Extra elements not asked for                                     |
| Naming & context | —                                                                                                                                          | Blank/default-named frames/components; unclosed/over-cap context  | Default-named leaves; missing `purpose`; name↔role contradiction |
| Responsiveness   | Squeeze-probe escape; bounds already escaping at authored size                                                                             | Unforced FIXED on text-bearing node; HUG-width multi-word text; missing min/max contract (prefs only) | Long text without a maxWidth                                     |
