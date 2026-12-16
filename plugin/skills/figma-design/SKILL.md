---
name: figma-design
description: >-
  Use whenever the user wants to build, create, edit, or restyle anything in Figma —
  a dashboard, UI screen, component, layout, or design system, even if they don't say
  "Figma". Teaches the three-pillar practice (design system, component-first,
  everything responsive), the value grammar, and the exact tool mechanics
  (bind_variable, apply_style, instance overrides, sizing) that make output correct,
  not just valid. Invoke before building or editing in Figma.
version: 0.5.0
---

# figma-design skill

Purpose: this skill teaches how to operate the full tool surface well. It deliberately
does not encode visual taste or a house style. The user specifies how the outcome looks,
per request. Principles and mechanics age well. A baked aesthetic does not. The skill
covers the full surface: create, inspect, and edit. Edit includes the current selection.
There is no create-only vs. edit split.

---

## Address the file first

Call `status()`. Read the target file's `fileKey` from `joined[]`. Pass that `fileKey` on
every subsequent file-tool call. If several files are joined and the target is ambiguous,
ask. Never guess. `figma-connection` holds the full addressing doctrine: the session pair,
multi-file driving, and every error response. Load it on any addressing or connection
question.

---

## Start-of-work guard — is there a design system?

Design-system-first is a decision, not a mandate. Detect one before you build. Call
`get_variables` for the local collections. Call `get_styles`. Call `get_components`. Any
one of them that returns a non-empty result is the signal. When all three are empty, ask.

- Found one → adopt it by default. Reuse and extend its tokens / styles / components, the
  single source of truth. Never duplicate what already exists.
- None found → the user's call. Offer to establish one, but do not impose it. For a quick
  one-off or mockup, direct values are fine. Ask when it is unclear which the user wants.
- Committed to a system with no color tokens → establish them first. `get_variables` that
  returns no `COLOR` variable is a build-blocking precondition, not a to-do. Create the
  palette before the first styled node. A value you write now to bind later never gets
  bound. A raw hex reads back exactly like a token value that has since drifted.

---

## The three pillars

The practice stands on three pillars of equal weight. Each pillar ships its basic level
here. `figma-bridge-prefs` may raise any pillar to a strict level and supply concrete
values.

1. **Design system.** One source of truth. You enter it by writing the wrapper.
   - **Single source of truth.** Reuse tokens and components. Never duplicate.
   - Bind by writing the wrapper. The default way to use a token is the write:
     `fills: ["var(surface/2)#141B2E"]`, `text.font: "style(Heading/H2)font(Inter,SemiBold,20)"`.
     An inline `var()` / `style()` wrapper binds as it lands (grammar:
     `references/grammar.md`). A `style()` on `fills` / `strokes` / `effects` / `grids`
     is different in kind. It owns the whole field: `effects: "style(AB/Blur)"`. It is a
     reference and not an entry, so a style beside literal siblings is refused rather
     than written. Never write a bare value that only equals a token. The read-back
     cannot tell it from a hardcode that has drifted. `bind_variable` and `apply_style`
     are the retrofit route. That route covers a node you are not otherwise writing. It
     also covers `bind_variable`'s collection-mode pin. The grammar cuts three splits
     finer than Figma's binding surface: per-corner radius, per-side stroke weight, and
     per-range run color. All three degrade to a literal plus a warning. Bind them
     uniformly, or take the literal knowingly.
2. **Component-first.** Repeats and stateful things become components before you place
   them. Instances inherit from the master. Never build-place-promote: you cannot
   componentize a node inside a SLOT at all. `references/components.md` holds the
   modeling doctrine. That doctrine is what must be a component, variants vs booleans,
   slots vs visibility toggles, and what to build last. Load it before you create any
   component, variant, or slot.
3. **Everything responsive.** Nothing is FIXED without a reason. Masters hug while
   instances fill. Text wraps instead of overflowing. Containers hold the floors as
   min-sizes. Collections flow with wrap or hold with grid. Squeeze-check a master
   before you call it done. `references/responsive.md` holds the doctrine: the two
   layers, the sizing roles, wrap vs grid, slot sizing, and the device layer. Load it
   before you size any component, slot, or text block.

> **Basic level only.** This skill ships only the basic (reactive) level of the three
> pillars. At that level you adopt a system if one exists. You reuse before you create.
> You bind an existing token. You keep components responsive at the floor level. A
> user's `figma-bridge-prefs` may raise these to a strict/proactive level. It may also
> supply concrete values: tokens, spacing scale, type ramp, naming, file organization,
> data display, and breakpoint widths. See `docs/specs/customization.md` in the repo
> (not shipped) (principle 14).

---

## Operating rules

Rules for running the surface smoothly and cheaply:

- Reuse before create. Search for an existing component or token before you create a new
  one. Call `get_components` and `get_variables` first. Call `create_component` or
  `create_variables` only when nothing exists. `create_variables` EXTENDS a collection
  when you name an existing one, or when you pass `collectionId`. It never forks a
  duplicate. It skips a same-named variable and points at `update_variables`.
- "check my selection" → call `inspect` on the selection. Describe it. Read it. Do not
  assume.
- Mind token usage. Batch calls where the API allows. Prefer a scoped read over a
  whole-document scan. Do not re-scan the document when you already hold the ids.
- Check after the build. Run `export` for a PNG, and a `get_node` or `inspect` read-back,
  every time. A visual-only check misses binding state. **Verification discipline** holds
  the full procedure.

---

## Read the turn-start presence block

Every turn opens with an injected `figma_bridge:` YAML block. See
`docs/specs/plugin-presence.md` in the repo, not shipped. The block gives passive
awareness. You do not request it. Its per-file `pending_edits` / `pending_edits_state`
fields say what the user changed since your last drain. What to do about them:

- **`pending_edits > 0`** → call `pull_changes({fileKey})` before you act on that file's
  existing nodes. The user edited them since your last read. If you act blind, you risk
  clobbering the user's change.
- **`pending_edits` near or above the drain's own limit, or a drain that returns
  `truncated: true`** → re-evaluate, do not replay. One call returns at most `limit`
  entries. The default `limit` is 100. A truncated call carries a `remaining` map,
  `{total, frames: [{fr, n, …}], other}`. That map already names where the rest are.
  Re-read those frames instead of consuming the list a hundred at a time. Concentration
  decides. 100 changes in one frame is one cheap re-read. 100 across twenty frames is a
  drain.
- **`pending_edits_state: gap`** → the change feed lost part of the history. Drain the change feed.
  Then re-read what you already hold. Never assume that what the drain returned is
  everything that happened.
- **`pending_edits_state: no_baseline`** on a file you have not read yet obliges nothing.
  The reads you were going to make are the baseline.
- **Both fields absent** → "unknown, no signal". Never read it as `0`.

How often you check again beyond that is a preference. The preference covers a re-read
before every batch, not only before a destructive op. See `figma-bridge-prefs`.

The same block's reachability fields are `figma-connection`'s. Those fields are
`recently_offline[]` and `relay: unreachable`.

---

## Report your progress

Always keep the panel current. `report_status` writes one live line onto the Figma
plugin's agent-status panel. Your row is a progress dot, a label, and that line. Narrate
what you do. Never work silently. Never let the line go stale. Update the line before you
start a step, not after. The call is **fire-and-forget**: display-only, latest-wins, no
round-trip, and no return to act on. It is one cheap call, so always send it. It is not
feedback. There is no Send, no human gate, and nothing reaches GitHub. Do not borrow
`figma-feedback`'s record-don't-send etiquette.

- Update per unit of work, always, but not per tool call. Post a line the moment you
  begin a coherent step. Post a fresh line whenever the work materially shifts. Every
  figma call already marks your row busy by itself. The busy dot is the per-move
  loader. Before your first line, the row shows a wordless skeleton. After it, the row
  keeps your last line while the dot pulses. So you do not narrate per call. You post at
  the step boundary. A stale line stays on screen until your next line. Never fall
  silent. Never skip a step's line. A new step always gets a new line.
- Say the intent, not the mechanics. Write one present-tense line, the line a watching
  user would say: `Wiring the 4 stat cards`, never `calling set_instance ×4`. No tool
  names, node ids, or param dumps.
- Use `level: 'normal'` by default. Use `'error'` only for a genuine failure the user
  should notice: `Font missing — used a fallback`, `Couldn't bind the token — hardcoded instead`.
  Never use `'error'` for an expected error, a handled error, a value the schema refused,
  or normal completion. The dot settles green on Stop. Busy is automatic. Never set it.
- Usually omit `label`. `agentType` or "Agent" is fine. Set one friendly name only when
  `agentType` is unhelpful or absent, so the row is not a generic "Agent".

```
report_status({ fileKey, text: 'Wiring the 4 stat cards' })
report_status({ fileKey, text: 'Font "Inter Tight" missing — used Inter', level: 'error' })
```

`fileKey` addresses the file like every tool. See **Address the file first**.

---

## Naming discipline

Every node ships with a meaningful `name`. The layer panel is the design's first read,
for both agents and humans. Name each node for what it is or what it does. Never leave a
Figma default such as `Frame 12` or `Rectangle 3`. This is discipline, not tooling: every
create accepts `name`, and nothing enforces it server-side. `figma-bridge-prefs`
`references/house-style.md` holds the concrete convention as a user preference. The
convention is descriptive PascalCase / Title-Case, with the mandatory component `/`
taxonomy (`Button/Primary`). This skill ships only the floor. See
`docs/specs/customization.md` §11 in the repo (not shipped) (principle 14).

---

## Organize the file

Placement is documentation. Where you put a thing tells the next reader whether they can
safely edit it. A master beside one screen reads as local and editable. The same master
on a design-system page reads as shared and load-bearing. `references/components.md` §2
says what becomes a component. This section says where it goes.

- **Pages by scope.** Site-wide parts go on a dedicated design-system page: buttons,
  chips, inputs, cards, and table rows. That page is shared vocabulary. Edit it with
  care. A block that exactly one screen consumes stays on that screen's page, beside its
  only consumer. Interleaved on one canvas, the two are indistinguishable.
- Name every page. `create_page` takes a `name`. To rename a page that earned its purpose
  later, call `update_node` on the page's own id from `list_pages`, with `patch: {name}`.
  A PAGE is a valid `update_node` target. Only the file/document node refuses a rename.
  Never leave a `Page 1` standing.
- Masters get a deliberate home. `position` the anatomy you componentize as a spaced grid
  on its page. Never use the `[0,0]` that every unpositioned page-root create lands on.
  Piled masters read as unplaced, and enough of them is a review finding.

The concrete page set and grid spacing, if any, come from `figma-bridge-prefs`.

---

## Data coherence

The truth half of pillar 1: one source of truth governs data the way it governs tokens. A
rendered number is a claim. These are correctness, not taste. They hold with or without a
design system:

- One dataset drives related and repeated content. Keep one price table and one precision
  per asset. The same record renders the same number everywhere it appears. A figure you
  invent per card renders perfectly and is still wrong.
- Chart chrome derives from the series it frames. Gridlines, axis ticks, and the legend
  come from the same extent and scale as the data. An axis whose top sits below the
  tallest bar is a broken chart that looks fine.
- A spark or mini-chart's shape derives from the metric it decorates. A negative delta
  never gets a rising spark. The sign and the shape are one fact drawn twice.

---

## Context — the hidden note

`context` is a round-trippable markdown note stored on a node. It holds the non-derivable
why that a structural read cannot give: purpose, role, status, constraints, and links.
Write meaningful notes on masters and load-bearing frames. `references/mechanics.md`
holds the authoring shape, the size budget, and the over-cap boundary, under **The
context note**. Load that section before you write or repair a note.

---

## Workflow spine

The ORDER is a default, not a mandate. Adapt it to the request. An edit task starts at
step 6. Two artifacts inside it are not adaptable. They are gates: the census (step 3, a
step of its own) and the binding sweep's closing block (step 7). A build that skips
either is not done, whatever it looks like.

1. **Tokens.** Establish or reuse variable collections: color, spacing and typography
   scales.
2. **Styles.** Map tokens to text styles and effect styles.
3. **Census.** This is a step of its own, with an artifact. Run component census pass 1
   below. Write BOTH outputs before you continue. Post the decision table in your
   progress narration. Write the same table as a `context` note on the design-system
   page. These outputs are the only way into step 4.
4. **Components.** ENTRY TICKET: this step OPENS by posting the census table. Your first
   narration line here restates the table, or names the DS-page note that carries it. A
   components stage that opens any other way is out of order. Go back to step 3. Build
   master components. Add variants through `combine_variants`. Complex components go
   last: tables, data grids and calendars. Model them on paper first
   (`references/components.md`).
5. **Layout.** Auto-layout is the default, and the tool's default too. Every created
   FRAME and SLOT is a vertical stack unless you set `layout: {mode: 'NONE'}`.
   State `layout` yourself for direction, gap, and padding. State `sizing` with it, or
   the stack hugs a stated `size` away (`references/mechanics.md`, **Fixed-size
   frames**). Use `NONE` for frames whose children really are placed by coordinate. One
   example is a plot area that holds gridlines or scatter points. Use it for nothing
   else. Align siblings with layout, not coordinates: a shared column is one auto-layout
   parent with a `gap`, never hand-matched `x` offsets. `references/responsive.md` holds
   the sizing doctrine: which axis FILLs, which node holds each floor, and wrap vs grid.
   The concrete spacing scale, if any, comes from `figma-bridge-prefs`.
6. **Content.** Populate text, images and instance overrides.
7. **Verify.** Run `export` and a read-back. Check token bindings and instance types.
   CLOSING BLOCK: your final report ENDS with the rates. The rates read
   _"N of M token-valued paints bound · N of M text nodes styled · every file-defined style applied ≥1× · the census names N masters, `get_components` returns M — N == M, or the census's revision list explains the difference"_.
   See Verification discipline. The count check is the same arithmetic honesty the rates
   are. Write a revision you discover at closing time INTO the DS note before you write
   the closing block. The note is the record. The closing block only reports it. A
   correct subtraction in the report beside a stale note is still a census that lies. A
   report without the closing block is not a report. A build that looks right and is
   unbound is a failed build.

### The component census — two passes, both written

Pass 1 is step 3, a step of its own: walk the BRIEF. Before the first master, list every
block and every interactive element the brief names. For each one, decide component or
frame with the litmus (`references/components.md` §2). Write the decision in three
columns. Write it in your progress narration AND as a `context` note on the design-system
page:

| Element (from the brief) | Decision | Why (Q0/Q1/Q2/Q3 — or the four NOs) |

A frame decision with no written NOs is a stop. A repeat count cannot see a
one-occurrence role. The brief walk can. The brief holds the banner and the close control
even when no repetition ever happens.

Pass 2 runs at every screen boundary: walk the REPEATS. Before you assemble every screen
after the first, stop. Write a census in your progress narration. The census has three
columns and one row per repeated element:

| Element (by construction, not content) | Seen where | Master |

List every element whose construction now exists twice. The two occurrences are on the
screens you built, in the brief's descriptions of screens to come, or one of each. Shells
and wrappers count. A boxed container with a title row over a body IS an element even
when every occurrence holds different contents. Two things that share their box, their
header arrangement, and their body arrangement are one element wearing different
occupants. Slots and properties carry the difference (`references/components.md`). For
each row, name the master that carries it, or create that master before you assemble the
screen. A repeat with no master is a stop, not a note.

Why a census and not just the rule: in every observed large build, the elements a brief
happened to name got masters. The un-named repeating shell was hand-built on every
screen. The components phase felt finished. Attention was spent on content. The abstract
rule lost to the concrete examples. The census forces the classification to run at the
screen boundary. That boundary is exactly where reuse is cheapest, and where rebuilding
is about to become the path of least resistance. A single-screen task never runs the
census. A six-screen build runs it five times, and it is three lines each time.

For edits to an existing file, start at whichever step is relevant. That is often Content
or Verify first, to understand the current state.

---

## Verification discipline

After any build or edit:

1. `export` the frame as a PNG for a rendered snapshot.
2. Call `get_node` or `inspect` to read the data back. Check that:
   - every token-valued fill / font carries its `var(…)` / `style(…)` wrapper. A bare
     hex where a token holds that value is an unbound value, not a bound one. A styled
     field carries the wrapper once, on the field itself
     (`fills: style(Glass/Fill)[#141B2E99]`). So a bare hex inside those brackets is the
     style's own value, not a miss.
   - instances read back with `type: INSTANCE` and correct `component` references.
   - layout mode, sizing, and padding match intent.
   - every outward effect is on the node and visible in the PNG: shadow, glow,
     `align=OUTSIDE` stroke, and blur. A clipping ancestor cuts the render, never the
     data (`references/mechanics.md`, **Clipped effects**).
3. Sweep before you call it done. Scope a sweep to what you built.
   `search({fileKey, scope: 'node', nodeId})` bounds the scan. `limit` bounds only the
   page of results the tool returns. The Figma plugin scans the whole scope either way.
   The one deliberate exception is the usage query below.
   - **Orphans.** A result carries `size` unless you narrow it away, so the sweep itself
     reports `[0, 0]` leftovers. It does not report the hidden ones. `match` has no
     visibility predicate, and the scan never returns `visible`. `visible` appears only
     as `visible: false` in an unprojected read-back. Any narrowing `profile` drops it.
     Promote, instance, or remove what is left. A raw shape that repeats a master's
     anatomy is the same finding.
   - **Inventory.** Reconcile what this build made against what uses it. Call
     `get_components` for the local components only. Leave `includeRemote` off. That
     option walks every instance in the document. Then, for the few masters and tokens you
     doubt, call `search({fileKey, match: {instancesOf: '<exact master name>'}, limit: 1})`
     and `search({fileKey, match: {variableId: '<id>'}, limit: 1})`. Those two run at
     document scope on purpose. A build-scoped zero only means "this screen doesn't use
     it". That is why you spend them on a handful and never on the library. Each one
     costs the Figma plugin a per-candidate lookup besides. Unused is not prunable.
     Remove only what this build created and nothing else references. Report anything
     older to the user. When you remove a thing, every binding that pointed at it breaks,
     and nothing warns you (`references/mechanics.md`, **Limits**). Promote what the build
     hand-rolled twice.
   - **Structure.** Collapse a single-child wrapper that decorates nothing. Give siblings
     distinct names. Keep an instance named for what it instances. Redundant nesting and
     orphan / hidden nodes are mechanical checks in the `figma-reviewer` skill, in its
     `references/checks.md`. Build so they find nothing.

Two things announce a binding that did not land. The write's own reply announces it
first: `var(surface/2): no variable with that name — literal applied unbound`. The
missing wrapper in the read-back announces it second. The literal landed either way. It
looks right on the PNG, and it is bound to nothing.

A field that reads back differently from what you wrote signals a call that succeeded
silently with a wrong result. File a bug through the `figma-feedback` skill.

---

## Wrapping up — offer the feedback review

When you finish and report the result, and this task recorded new tool friction, load the
`figma-feedback` skill. Then run its end-of-work review. The friction comes from your own
`record_feedback`, or from a subagent's report that names it. The gate's shape, batch
semantics, and etiquette are that skill's alone. Offer the review once as you wrap up,
never mid-build. If this task recorded nothing new, say nothing.

---

## Fiddly mechanics

`references/mechanics.md` documents the calls that get wrong most often, with exact
patterns. Load that reference when:

- setting text content on an instance child
- choosing sizing for a fixed-size frame
- binding a token by the inline wrapper, or by the `bind_variable` / `apply_style`
  retrofit
- combining variants
- adding a shadow, glow, or blur
- importing an SVG
- filling a slot
- drawing a divider
- writing or repairing a node's `context` note

`references/grammar.md` holds the atom value formats: color, font, gradient, effect,
stroke, sizing and constraints. Load it when you write or read any atom value.

`references/components.md` holds the modeling decision that comes before those calls.
That decision is what becomes a component and when, variants vs booleans, slots vs
visibility toggles, and complex components last. Load it before you create any component,
variant, or slot.

`references/responsive.md` holds the sizing decision. That decision is FIXED vs HUG vs
FILL, min/max floors, wrap vs grid, slot sizing, and the squeeze check. Load it before
you size any component, slot, or text block.

---

## Limits (know before hitting them)

`references/mechanics.md` holds the tool limits under **Limits**: unbound TEXT
properties, deletes that break bindings, rotated-node geometry, and off-canvas reads.
Load it before you work around anything surprising. When a limit blocks a task, record it
through the `figma-feedback` skill, as a proposal or a bug, whichever fits. Then continue
with the best available workaround.

## User preferences

If a skill named `figma-bridge-prefs` is in your available skills, and it is not yet
loaded, load it. Then read its `references/house-style.md`, if you have not already read
it this session. The read is not gated on a fresh load of the skill. The skill is often
already loaded at build start, so a load-gated read would silently skip the house style.
`figma-bridge-prefs` raises the level of the defaults above and supplies concrete values.
It may only make you stricter. It never relaxes the verification discipline. If you
loaded `figma-bridge-prefs` but could not read its reference, say so. Then proceed on the
basic floor. Do not proceed as if the house style applied. An absent or unreadable
`house-style.md` simply means the basic floor, never an error. Match the exact name
`figma-bridge-prefs`, not a prefix or a substring. If none is present, you may offer to
run `figma-setup` to create one.
