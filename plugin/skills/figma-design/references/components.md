---
name: figma-design/components
description: Component-modeling doctrine for the figma-design skill — what becomes a component and when, variants vs booleans, slots vs visibility toggles, and what to build last. Load before creating any component, variant, or slot.
---

# Component modeling reference

What to model as a component, when to create it, and which mechanism carries which kind
of variation. `mechanics.md` holds the calls themselves: `combine_variants`' axes, instance
text overrides, and `update_component`'s property binding. This file is the decision that
comes before them.

---

## 1. A component exists before it is placed

The moment you know a thing repeats, or that it carries named states, create the master
first. Place the instances after. Never build one, copy it five times, and promote
something later.

- Author the master once, with one `create_tree` whose root is `type: "COMPONENT"`. The
  master and its whole anatomy arrive in a single call. `create_component` promotes a node
  that is already on the canvas.
- A master cannot contain a master. Figma has no nested masters, and the write face
  refuses one before it creates anything. Build the inner part as its own master. Place
  an `INSTANCE` of it inside the outer one.
- Place instances, one per occurrence:

```json
{
  "spec": {
    "type": "INSTANCE",
    "component": { "id": "<masterId>" },
    "name": "ActivityRow"
  },
  "parentId": "<listId>"
}
```

The read-back is the proof. An instance reads back as `type: INSTANCE` with a `component`
reference. A hand-built copy reads back as `type: FRAME`.

Here is why the order is not a matter of taste. Promote-later is irreversible in the place it
matters most. Figma refuses to componentize a node that lives inside a SLOT. The call returns
Figma's own refusal, `Cannot create component from node`. Placing an INSTANCE into a slot
works normally. Nothing warns you on the way in. By the time the refusal arrives, the thing
is built, filled and positioned inside the slot. The only way out is to rebuild it outside
the slot, componentize it there, and re-place it. Getting the order right costs one extra
call. Getting it wrong costs the subtree.

The copy-and-reconcile version fails more quietly. Five hand-built rows are five things to
change on every later edit. They drift the first time one is touched. No tool tells you
they were meant to be one thing.

---

## 2. What must be a component — the litmus

Run four questions on every construction. ANY yes makes it a component,
created before placement (§1). All four no let it stay a frame. You
write the four NOs down (the census, SKILL.md).

- **Q0: Block.** Is it a screen-level block, a direct child of a
  screen's content region? Then it is a component, even at one
  occurrence. No judgment here. Blocks and shells repeat by role across
  screens and products. The reviewer checks this in one sweep.
- **Q1: Reuse.** Can it be reused, and is the reuse worth it? The reuse
  is worth it when ANY of these holds:
  - **Propagation**. A later change to it should reach every copy.
  - **Next screen**. The product's next screen could plausibly carry it.
  - **Workbench**. Someone would take it alone. They would export it as a PNG
    for development. They would drag an instance to squeeze-test its sizing,
    without dragging the whole screen. They would deliver it as one unit.

  Reuse counts INSIDE masters too. The same anatomy carved into two
  or more masters is itself a component. The masters instance it.
  Worked case: three table-row masters each hand-built the same Status
  cell (box + chip, same padding). One edit then means three carvings,
  and a missed one drifts the tables apart. The cell is a component.
  The rows hold instances. The census enumerates in-master reuse the
  same as page-level reuse.
- **Q2: States.** Does it carry states: hover, active, selected,
  disabled, loading, or variant looks?
- **Q3: Role or asset.** Is it a pattern the web has a name for:
  banner, dialog, toast, pagination, breadcrumb, tab bar, close control?
  Or is it an icon, logo, glyph, or identity mark? Assets are
  components always, no questions asked.

Worked against real cases: a hero banner passes Q0 (and Q1 propagation,
Q3) at one occurrence. A close control passes Q3: the asset clause, not
a repeat count. A chart's plot interior fails all four and stays a frame.

**Two decisions, not one.** The litmus decides component-or-frame. WHERE
the master lives is the placement rule (SKILL.md, *Organize the file*). A
master one screen consumes sits beside that screen. A shared master sits
on the design-system page. A one-off block is a cheap local component.
Placement answers the cost. Skipping the litmus never answers it.

**The cost counterweight.** Model minimally. A plain component beats a
variant set until a second state is real. A slot beats an axis for an
open occupant (§4). Never add an axis or property for a state nobody
named. A wrong abstraction costs more than the duplication it replaced.

**The undecided case.** When a construction's final shape is genuinely
unknown, leave it a frame. Re-run the litmus at the screen boundary.
One hard exception: never park an undecided piece inside a SLOT. §1's
refusal makes promotion impossible there.

A brief's component inventory is a floor, not a ceiling. The
strongest observed failures were scope. The things the brief happened to
name got masters. The things it did not name stayed frames: a banner
named only in the screens section, a close control named nowhere.
The litmus decides from the design, never from the list. The mechanism
that makes it run is the census (SKILL.md). Pass 1 walks the BRIEF, so
it finds a one-occurrence role where a repeat count is blind.

If a `figma-bridge-prefs` skill is installed it may raise this, up to _everything placed on a
page is an instance_. Defer to it when it does. This file is the floor.

---

## 3. Mutually exclusive states are one variant axis, not two booleans

Two flags that are always opposite are one axis wearing two names. Model the axis:

- Author each state as its own component named `Property=Value` (`State=Connected`,
  `State=NotConnected`). Then `combine_variants` them into one set. The axes come from the
  names, not from a param (`mechanics.md`).
- Select the state per instance: `set_instance({instanceId, properties: {State: 'Connected'}})`.
- Compose the parent from slots that receive the variant instance (§5), so the parent
  does not have to know which state is in it.

Here is what a boolean costs you in this case. A BOOLEAN property only toggles `visible`, so the unchosen
branch stays in the tree, present but hidden. Figma lays out only what is visible, so it
excludes a hidden child from its parent's auto-layout entirely. Nothing sizes it and nothing
resolves its `HUG`, so it keeps the size it was born at. A frame created without a stated size
is born 100×100. That size is exactly what the hidden branch reads back, long after the
visible one has grown. Two booleans also admit four states when exactly two are valid, and
_n_ booleans admit 2ⁿ. Nothing enforces the pairing you had in mind. Booleans are for
genuinely independent show/hide: an optional badge, an optional caption.

Put the axis on the smallest part that varies. Hoisting it upward multiplies variants. A
two-state action area inside a top bar is 2 variants of the action area, or 2 variants of the
whole bar. The second number multiplies again with every other axis the bar acquires.

Worked example: a top bar with a connected and a not-connected state.

- `TopBar` is a plain component with slots `Heading` and `Actions`.
- `Actions` is a component set with one axis: `State=Connected` (status pill + disconnect)
  and `State=NotConnected` (connect button).
- Each screen places a `TopBar` instance. It places an `Actions` instance into its `Actions`
  slot. It selects the state with `set_instance`.

This split is also what the surface allows. `update_component` creates slots per component.
`update_component`'s `slots` is skipped with a warning on a COMPONENT_SET. The shell that
holds slots is a plain component. The part that varies is the set.

Page identity is never a variant axis. A sidebar modeled as
`Active=Overview/Payments/Accounts` is the smallest-part rule violated at file scale. N
pages would mean N near-identical shell masters. Each one would duplicate the brand block
and every nav row. Each one would differ only in which row is active. The correct model is
this section's own pattern. It is a plain shell (logo + a `Menu` slot) with the active state
living on the menu ITEM. The item owns the axis. The shell never knows which page
it is on.

---

## 4. Alternative occupants are a SLOT or an INSTANCE_SWAP property

A region specified as holding "a legend chip **or** a segmented control" varies in occupant,
not in visibility. A boolean can say whether something shows. It can never say which thing
is there. Two hard-wired children and a toggle is the wrong model. It fixes the set of
occupants at authoring time. It pays §3's hidden-child cost for the one not chosen.

Two mechanisms, chosen by whether the set of occupants is open:

- **SLOT: open-ended occupant.** The component declares an empty region. Each instance fills
  it with whatever that screen needs (§5). The master decides nothing about the occupant.
- **INSTANCE_SWAP property: closed set.** The master carries a child instance and a property
  that swaps its main component:

```json
{
  "componentId": "<cardId>",
  "add": [
    {
      "name": "HeaderControl",
      "type": "INSTANCE_SWAP",
      "defaultValue": "<componentNodeId>",
      "targetNodeId": "<childInstanceId>"
    }
  ]
}
```

Then per instance: `set_instance({instanceId, properties: {HeaderControl: '<componentNodeId>'}})`.
Two things to get right: an INSTANCE_SWAP value is a component node id. It is the `id` field
on `get_components` results, not the `key`. `preferredValues` takes the `key`, and the docs
used to say `key` here. An empty string is refused. A SLOT property is different: its default
is `""`. `update_component` accepts a `key` in `defaultValue` and resolves it for you.
`set_instance` does not, so give that one the id. `targetNodeId` is what makes the property
real. Omit it, and `update_component` adds the property unbound. `set_instance` on it is
inert, and a `warnings[]` entry says exactly that.

When the region already holds an instance and you only need to point it elsewhere,
`swap_component({instanceId, mainComponentId})` does it with no property modeling at all.

---

## 5. Slots in practice

An instance is sealed except its slots. The only place an instance
can receive new children is a SLOT. A blocked write now says so itself.
The refusal names the sealing INSTANCE. It states the per-instance write
ceiling as a Figma rule. It lists the three ways through (a SLOT ·
`update_component({slots})` · build at page level + `reparent_node`).
Trust that sentence over any older error text quoted in docs.

So any region of a master that must receive content later needs a slot
in the MASTER, at authoring time. A property-gated child also works. A
header's trailing end and a card's action area are two such regions.

The same is true of geometry. An instance sublayer's SIZE is not
overridable. The write answers ok with "size not applied". A per-instance
difference in bar height, column width or track length is a VARIANT axis, a
sizing property, or slot content. You decide it at modelling time. It is
never an update_node on a compound id after placement.

A region without one is closed forever in every instance, and the
content then lands in whatever slot exists. The observed failure was a
header-row button the brief named. It was built into the body slot,
because the master's header had no slot and no property, and the placed
instances could never grow one.

- `update_component` creates slots, and `create_node` does not. A `create_node` with
  `type: 'SLOT'` gives you a FRAME placeholder and a warning saying so. The real slot comes
  from the `slots` param.
- **Per component, never on a set.** On a COMPONENT_SET every entry is skipped, named in
  `slotsSkipped`, with a warning. Give the slots to a plain component (§3).
- A slot is born as a vertical stack. `update_component` creates an entry that names no
  `layout` with vertical auto-layout. A bare string name is such an entry.
  `update_component` pins a `size` that the entry states to `["FIXED","FIXED"]`, so the
  stack cannot hug it away. Avoid the stack with `layout: {mode: 'NONE'}`. Or state any
  other layout, and own the `sizing` with it. Children of the stack can `FILL`.
- The entry carries a full spec. `slots: [{name, …spec}]` where the spec is `update_node`'s
  own patch with `name` required. `layout`, `fills`, `size`, `sizing`, `radius`, inline `var()`
  wrappers and a `style(Name)` reference on a whole styleable field all land in the same call.
  Worth knowing: a fresh slot is born with defaults of its own. `mechanics.md` holds the
  sizes and the opaque fill, under **A write into a slot is read back, then trusted**.
  So state `fills: []` unless white is what you meant.

```json
{
  "componentId": "<topBarId>",
  "slots": [
    {
      "name": "Heading",
      "fills": [],
      "sizing": ["FILL", "HUG"]
    },
    {
      "name": "Actions",
      "layout": { "mode": "H", "gap": 8 },
      "fills": [],
      "sizing": ["HUG", "FILL"]
    }
  ]
}
```

- Size a slot by its tier (the sizing doctrine is `responsive.md` §6). An
  **optional** slot is a trailing region a screen may not use. It is authored width FILL,
  with height written to plain `0` at rest. An empty instance adds nothing to its bar, and
  nothing gets hidden per instance. Figma stores a sub-pixel epsilon for 0. Any
  read-back height under 1px IS the 0 you wrote, never a drift to repair. A
  **required-content** slot is one the component is meaningless without. It is HUG with no
  stored height. The children own their heights, and any floor lives on the container
  as a min-size. Either kind, once filled: set the instance slot's height sizing to
  HUG in the same breath. A FIXED-0 slot clips its content invisible.
  `clipsContent` is born true.
- Check the reply. `slotsCreated` / `slotsSkipped` are name lists and are always present.
  A slot that did not land is named there, not quietly missing.
- Fill a slot by placing an INSTANCE into it: `create_node` with the slot as `parentId`,
  or `reparent_node({nodeId, parentId: <slotId>})`. Do not build raw content inside a slot and
  plan to componentize it later (§1).
- After filling a slot, read the write back. Diff it against what you sent. Layout and
  sizing are the fields that quietly land differently. The slot's own defaults are part of
  what you are diffing against. `mechanics.md` holds the read-back and the diff, under
  **A write into a slot is read back, then trusted**.

---

## 6. Complex components last, and modeled before they are built

Tables, data grids, calendars, timelines, tree views: schedule them after the simple parts
exist. Write the model down before the first create.

State explicitly, in the plan rather than in the file:

- the columns / rows and the anatomy of one row.
- what varies per instance (which fields are content, which are properties).
- which states exist: empty, loading, error, selected, hovered.
- how it degrades at narrow widths: what wraps, what truncates, what drops.

Two reasons the order matters. Their correct shape depends on content and on tokens. You
only really have those tokens once the rest of the screen is built. Model them early, and
you model them against a guess. And they are the components most likely to land inside a
slot, where a wrong guess cannot be re-promoted (§1). The fix is a rebuild, not an edit.

One row anatomy with a `Type` variant axis beats five row components. It also beats one row
with five booleans, by both of §3's arguments.

---

## 7. Icons

An icon is a component (§2 Q3, assets always). You build it as a frame
wrapping the vector, never a bare vector. The frame carries the family
size. The empty rim inside it is part of the icon. The frame is what
exports and what instances swap. Discipline, not numbers:

- Ink stays inside the live area. The outer rim is inviolable. It
  is the icon's built-in breathing room, so icons never crowd what sits
  beside them.
- **One set, one stroke voice.** Same stroke weight, same caps, same
  corner treatment in every glyph of a set. A set should look like one
  hand drew it.
- Snap ink to whole pixels. Off-pixel coordinates blur at render.
  Whole numbers in the vector geometry, always.
- Center by eye, not by box. An asymmetric glyph (a play triangle)
  sits nudged off mathematical center until it looks centered. An
  optically chosen off-center position is correct, not drift.

The concrete numbers are a house value (`figma-bridge-prefs`, house-style *Icons*). They are
the size family, the live-area split, the stroke weight, and the keyline proportions.
