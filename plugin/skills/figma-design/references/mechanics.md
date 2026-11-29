---
name: figma-design/mechanics
description: Tool-usage patterns and limits for the figma-design skill. Load when building, editing, or when a call isn't working as expected.
---

# Tool mechanics reference

Exact patterns for the calls that get wrong most often. Each entry shows the form
that works, the form that does not work (when relevant), and why.

> **Convention:** every file tool also takes a required `fileKey` (from `status()`). See
> the `set_instance` example under **Limits** for the full inline shape. The snippets
> below omit it for brevity. Add it to every call. (Addressing doctrine:
> `figma-connection`.)

---

## Instance text override — compound child id

**The problem.** `set_instance` sets a component property value on an instance. But if
`update_component` created the TEXT property with no `targetNodeId`, that property stays
unbound. The instance's text then does not change. The property is inert. Pass
`targetNodeId` at creation time instead, and the bind works. See **Limits** below. This
section is the fallback for a property left unbound. It also covers one-off content that
no property models at all.

**The fix.** Update the text node directly through `update_node`, with its compound id:

```
I<instanceId>;<masterTextNodeId>
```

The compound id is deterministic. You do not need to call `get_node` on every instance
to discover it. Call `get_node` on the master component once to read the text node id
(`masterTextNodeId`). Then build the compound id for each instance from that id and the
instance's id.

**What this route cannot carry: vector geometry.** Text, fills, strokes and the rest
override through a compound id normally. `vectorPaths` does not. Figma seals vector data
in an instance and refuses the write. It refuses on the instance, and on its nested
VECTOR sublayer alike.
The error message is *"This property cannot be overridden in an instance: vector-data"*.
A read of that same child still renders `vectorPaths`, so the round-trip looks open until
you write. Shape that varies per instance is a variant of a COMPONENT_SET, or content
placed through a SLOT. Decide that at modelling time, not at content time. Four KPI
sparklines were built as one component plus per-instance shape overrides. They had to be
rebuilt as a five-variant set.

**Full text patch.** When you update instance text, always supply a complete text
patch (content + font + color). A content-only patch (`raw.trim()`) fails when the
existing text holds mixed styles. Patch shape:

```json
{
  "nodeId": "I<instanceId>;<masterTextNodeId>",
  "patch": {
    "text": {
      "content": "Revenue",
      "font": "font(Inter, SemiBold, 14)",
      "color": "#111827"
    }
  }
}
```

`update_node` is `{nodeId, patch}`. The NodeSpec fields go inside `patch`. When a token
or a style binds the text you re-write, carry its `var(…)` / `style(…)` wrappers
into the patch. See **Binding variables and applying styles**.

**Efficiency shortcut.** When you override text on N instances of the same component:

- Long path: for each instance → `get_node(instance)` → parse child id → `update_node(childId, patch)`. That costs N extra round-trips.
- Short path: read the master's text node id once → build `I<inst>;<master>` for each instance → N `update_node` calls, 0 extra reads.

---

## Fixed-size frames — sizing

Auto-layout frames default to `HUG` sizing on both axes. That default collapses the
frame to its content. Set sizing explicitly whenever you want a fixed-size frame:

```json
{ "sizing": ["FIXED", "FIXED"] }
```

Values: `FIXED` / `HUG` / `FILL`. Tuple is `[horizontal, vertical]`.

On a create, it depends on whether you stated a `layout`:

- **No `layout` stated.** The create sets the frame to a vertical stack. It also pins the
  `size` you stated to `["FIXED","FIXED"]` for you. Nothing to add. Do you want it to
  hug? State `sizing` yourself, or omit `size`.
- **`layout` stated** (for `gap` / `pad` / a horizontal row). The layout is yours, and so
  is the sizing. Pass `sizing` alongside `size`, or the layout hugs the dimensions away.

On `update_node`, a layout on an existing fixed frame always needs `sizing` with it.

---

## Clipped effects — a frame clips by default

**The problem.** A shadow, a glow, an `align=OUTSIDE` stroke and a blur all paint
outside the node they sit on. The nearest clipping ancestor cuts whatever falls past
its edge. A frame clips unless you state otherwise. The create path never sets
`clipsContent` for you, so a created FRAME takes Figma's own default of `true`. The
data stays honest while the picture is wrong. `effects: [shadow(0,8,24,#00000059)]`
reads back exactly as written, because the effect really is on the node. The ancestor
is what cuts it. Only the PNG shows the loss. That is how one dashboard build shipped
29 of 29 shadowed nodes clipped. 17 of them showed nothing at all.

**The fix.** Budget for the effect before you add it.

- Compute its **reach**. The reach is how far it paints past the node's box, edge by
  edge, because the offset decides which edges pay. `shadow(x,y,r){spread=s}` reaches
  `y + r + s` below and `r + s − y` above. `blur(r)` reaches `r` all round. An
  `align=OUTSIDE` stroke reaches its weight. `inner-shadow(…)` and `bg-blur(…)` paint
  inside the node and reach nothing.
- Give every clipping ancestor between the node and the canvas that much slack on
  the edges the effect reaches. That slack is padding, gap, or plain size beyond the
  node's box.
- A wrapper that exists only to group its children has no visual reason to clip.
  Create it with `clipsContent: false`.

A read renders `clipsContent: true`, and omits the field when clipping is off. So an
absent `clipsContent` on a frame you read back is a frame that does not clip. That holds
only on an unprojected read. No narrowing profile carries `clipsContent` at all. One
profile, `profile: 'style'`, carries `effects` and drops `clipsContent` in its turn. So a
`profile: 'layout'` read-back shows a document with nothing clipping anything.

---

## Stroke-only SVG needs `fill="none"`

**The problem.** SVG's own default for `fill` is black. `create_from_svg` hands your
markup to Figma unaltered, and nothing rewrites it on the way in. So a stroke-only
`<path>` or `<circle>` that names no `fill` imports as a shape carrying a real
`#000000` paint. That paint is a black slab where a line icon belongs on a dark
surface. It is also an off-palette hardcode in every read-back afterwards.

**The fix.** Put `fill="none"` on every stroke-only element before the call:

```xml
<path d="M4 8h8" fill="none" stroke="#94A3B8" stroke-width="1.5" />
```

Nothing warns about the black. The check is a read-back of the imported subtree with
no `#000000` in any `fills`.

---

## Vector geometry — the path a read gives you writes back

**The shape.** A VECTOR node's geometry is `vectorPaths`, an array of `path()` atoms.
Both `create_node` and `update_node` write it. So the `vectorPaths` a read hands you goes
straight back into a patch:

```json
{
  "nodeId": "<vectorId>",
  "patch": {
    "vectorPaths": ["path(NONZERO,\"M 12 0 L 24 24 L 0 24 Z\")"]
  }
}
```

**Fill rule first, data second, both required.** `path(M 12 0 L 24 24 Z)` is the common
slip. It is `INVALID_PARAM` before anything reaches the document, and the message carries
the canonical form. Data Figma cannot draw is the other failure, and it degrades instead.
The node lands, `vectorPaths` drops, and `warnings[]` carries Figma's own error.
Per-point corners and caps ride in the atom's `{…}` channel. The full contract is in
`grammar.md`, under **Vector geometry**.

**Order inside one patch.** Assigning `vectorPaths` rebuilds the node's network. It also
resizes the node to the new path bounds. So the write applies a `size` stated in the same
patch after the geometry. State both, and the size you asked for is the one you get.
`warnings[]` names a path aimed at a node type that carries none. The write does not drop
it in silence.

Path data carries its own origin, and `position` translates it. Assigning `vectorPaths`
also walks the node to the path minimum. So data written in the parent's coordinates
(`M 60 76 … L 700 185 Z`) lands at those numbers. The final placement is
`stated + that walk`. The walk does not change 0-based data. Data in parent coordinates
with `position:[0,0]` lands where its numbers say. If you state both, they add together.
State one or the other.

**`position` and `layoutPositioning` in one patch.** State both together and both land.
The patch is judged on what it leaves behind, not on what the node held when it arrived.
You do not have to send `layoutPositioning:'ABSOLUTE'` first and the position second.

---

## A write into a slot is read back, then trusted

**The problem.** A slot arrives with defaults of its own. It is a vertical stack, born
100×100 with an opaque `#FFFFFF` fill. So a write into one lands on top of those
defaults rather than replacing them. `sizing` and `size` are where the request and the
result part company most often. Send a row `["FILL", "HUG"]` into a container that
cannot grant a fill. The `FILL` does not appear on the read-back, while
everything built on top inherits the width it did get. A write reports the degrades it
knows about in `warnings[]`. A slot entry's degrades carry the slot's name as a prefix.
But a warning is a signal that something moved, not proof of what landed. It says what
the writer knew to say, not what Figma did.

**The fix.** After you fill a slot, read the subtree back. Diff it against what you
sent:

```json
{ "nodeId": "<slotId>", "depth": 2 }
```

Compare `sizing`, `size` and `layout` field for field. Fix the drift before you build on
top of it. The repair costs whatever you stacked on the wrong number by the time you
notice.

---

## Single-edge dividers are per-side strokes

**The problem.** A 1 px rectangle that serves as a bottom border is a node somebody
has to keep in sync. In the flow it is a real auto-layout child that takes a gap of
its own. Out of the flow (`layoutPositioning: ABSOLUTE`) auto-layout ignores it, so
nothing resizes it. Either way its width is a literal. The first time the container's
width changes, the rule stops matching it. It stops silently, because there is
nothing invalid about a stale rectangle.

**The fix.** Put the edge on the node that owns it. Use a per-side stroke weight plus a
stroke paint:

```json
{
  "stroke": "stroke([0,0,1,0])",
  "strokes": ["var(border/subtle)#1F2937"]
}
```

Weights are `[top, right, bottom, left]`, so `[0,0,1,0]` is a bottom rule. The atom's
other keys (align, cap, dash) are in `grammar.md`. The border is now part of the frame,
and it follows every resize the frame makes. One caveat comes from that same grammar. A
per-side weight is one of the splits Figma cannot bind, so write the `var()` on the
paint in `strokes[]`. That is where the token you care about lives anyway.

---

## Gradient borders, and gradients that carry tokens

A gradient border is a gradient stroke, never a box-in-a-box. The
padded-wrapper form is a gradient-filled outer frame with a solid inner
panel. It costs a node. It forces concentric-radius math on the inner
corner. It kinks the corner when you skip that math. Paint the outline
instead:

```json
{
  "strokes": ["linear(135, var(brand/violet)#7C5CFF@0, var(brand/cyan)#22D3EE@100)"],
  "stroke": "stroke(2, {align=INSIDE})",
  "radius": "var(radius/xl)20"
}
```

One node, one radius, and the paint follows every corner by
construction.

Gradient stops bind to tokens. Bind them by default. Each stop
takes the same `var()` wrapper a solid paint does:
`linear(135, var(brand/violet)#7C5CFF@0, var(brand/cyan)#22D3EE@100)`.
The read-back returns the wrappers. A bare hex inside a gradient is
an unbound literal, exactly as it is on a solid. Reserve a paint style
for a gradient that is itself a named, reused thing (`Gradient/Hero`).
The style owns the whole field (`fills: "style(Gradient/Hero)"`), one
home for the recipe. The stop bindings ride inside the style's own
definition.

The wrapper is the write. An inline `var(Name)value` / `style(Name)value` atom
applies the literal and then binds by name. That is one call, with no id lookup:

```json
{
  "nodeId": "<cardId>",
  "patch": {
    "fills": ["var(surface/2)#141B2E"],
    "strokes": ["var(border/subtle)#1F2937"],
    "radius": "var(radius/medium)8"
  }
}
```

```json
{
  "nodeId": "<titleId>",
  "patch": {
    "text": {
      "content": "Revenue",
      "font": "style(Heading/H3)font(Inter,SemiBold,18)",
      "color": "var(text/primary)#F8FAFC"
    }
  }
}
```

The same atoms go straight into a `create_node` `spec` or any node of a `create_tree`
`tree`. Binding is a property of the value, not of the tool.

The read-back is the proof. `get_node` returns those same wrapped atoms:
`var(surface/2)#141B2E` and `style(Heading/H3)font(Inter,SemiBold,18)`. The wrapper
came back, so the binding is live. Write back what a read handed you, and you keep the
binding instead of flattening it to a literal.

Binding is by name, never by id. A name that resolves to nothing costs the
binding, not the write. The literal lands, and the reply names the token. The
message is `var(surface/2): no variable with that name — literal applied unbound`. It
arrives as a `warnings[]` entry or a trailing `Warning:` line. Which fields a wrapper
binds is in `grammar.md`, under **`var()` and `style()` rules**. Read that before you
assume a field binds.

A style owns the whole field. Figma holds one style link per slot, and a write to the
field directly detaches it. So `fills`, `strokes`, `effects` and `grids` are
either a style reference or a list of literals, never both:

```json
{
  "nodeId": "<cardId>",
  "patch": {
    "effects": "style(AB/Blur)",
    "fills": ["var(surface/2)#141B2E"]
  }
}
```

The mistake worth naming is the mix of the team's blur and your own shadow:

```json
{
  "nodeId": "<cardId>",
  "patch": {
    "effects": [
      "style(AB/Blur)bg-blur(24)",
      "shadow(0,8,24,#00000066)"
    ]
  }
}
```

That is `INVALID_PARAM`. The server raises it before anything reaches the document, and
the message is the fix:
`a style owns the whole effects list — use a style containing every effect you want, or write them all as literals (a style cannot be combined with literal siblings)`.
So put the shadow in the style, or drop the reference and write both:
`"effects": ["bg-blur(24)", "shadow(0,8,24,#00000066)"]`.

A read hands the reference back with the list it resolves to
(`effects: style(AB/Blur)[bg-blur(24)]`). That form is writable verbatim. The list rides
along, and the write never applies it as literals. Write a list that is not what the
style supplies, and the style still wins. One `warnings[]` entry names what did not
land. The full contract is in `grammar.md`, under **A styled field is a reference, not a
list**.

**On masters, not instances.** Bind variables and apply styles on the master
component. Instances inherit automatically. The next master edit overrides a binding on
an instance.

**`bind_variable`, the retrofit route,** for a field no write is otherwise touching:

```json
{
  "nodeId": "<masterNodeId>",
  "field": "fills",
  "variableId": "<variableId>"
}
```

- `field` is a **flat node field**: `fills`, `strokes`, `opacity`, `itemSpacing`,
  `cornerRadius`, `strokeWeight`, and so on. It is never a dotted path. There is no
  `fills.0.color`.
- `fills` / `strokes` bind every solid paint in the array. The tool takes no index. An
  inline `var()` binds only the paint it sits on.
- `variableId` is an id from `get_variables`. `field` and `variableId` are mutually
  required. The inline route takes names. This route takes ids.
- A field Figma cannot bind degrades rather than fails. The call succeeds, and
  `warnings[]` carries `field "effects" is not bindable on FRAME: …`. Effects take a
  style (below), not a variable.

**`bind_variable`'s other job, the collection-mode pin.** Omit `variableId` and
`field` entirely, and the call binds nothing. It pins which mode of a collection the
node uses:

```json
{
  "nodeId": "<frameId>",
  "mode": { "<collectionId>": { "modeName": "Dark" } }
}
```

Each entry takes `modeId`, `modeName` (resolved against the collection's modes), or
`clearMode: true`. Read it back as `explicitVariableModes` (`{collectionId: modeId}`).
The server refuses a call with neither a field binding nor a mode map. The reply is
`INVALID_PARAM`.

**`apply_style`, the same retrofit route for styles:**

```json
{
  "nodeId": "<masterNodeId>",
  "styleId": "<styleId>",
  "field": "text"
}
```

`field` is required, and is one of `fill` | `stroke` | `text` | `effect` | `grid`. It
names the setter to use, not the style's own type. A category mismatch is a hard error,
not a warning. One example is a paint style through `field: "text"`. Style ids come from
`get_styles`.

Spacing tokens are wrappers too. `layout.gap` takes a `var()` the same way a paint does.
The GRID spellings `rowGap` / `colGap` take one too. Each of the four `layout.pad` sides
takes one as well. So you bind a spacing scale inline, and it reads back visibly:

```json
{
  "nodeId": "<cardId>",
  "patch": {
    "layout": {
      "mode": "V",
      "gap": "var(space/8)8",
      "pad": ["var(space/16)16", 16, "var(space/16)16", 16]
    }
  }
}
```

`pad` binds per side, by position, because Figma holds each padding side as its own
field. The wrapper binds the two sides above, and left and right stay literal. A read
renders the wrappers it finds. So a bare `gap: 8` in a read-back is a spacing token that
was never bound. It is not a binding the read could not see. Write the struct back
verbatim, and the binding survives.

One pair is refused everywhere. `align: ["SPACE_BETWEEN", …]` with a variable-bound
gap is self-contradictory. Space-between means the gap is automatic. Every write
door refuses it. A document that already carries the pair refuses align edits until you
clear the gap. Call `bind_variable {nodeId, field: 'itemSpacing', clear: true}`, then
write.

Uniform binds, split does not. A wrapper on a per-corner `radius`, a per-side
`stroke([…])` weight, or a per-range `text.runs[]` atom writes the literal and warns:
`var(radius/medium) on a per-corner radius: a single binding cannot express per-corner values — literal applied unbound`.
Figma binds all four corners at once, or all four sides at once. So there is nothing
faithful to bind. Bind the uniform form, or take the literal knowingly. `pad` is not one
of these. Figma binds its four sides separately, so the grammar does too.

Rebind, do not delete-and-recreate. Removing a variable or a style breaks every
binding that pointed at it. The delete's reply says nothing about it. You see it
later, when the next `var(Name)` / `style(Name)` write degrades to "no … with that
name". Prefer `update_variables` / `update_styles` over a delete plus a create.

---

## The context note

You write `context` with `create_node` / `update_node`, through the `context` field. You
read it back in full on `get_node` / `get_nodes`. You also read it back as a compact
`contextSummary`, the frontmatter slice, on `inspect` / `search` / `get_components`.

Author it in this shape. Write frontmatter scalars, then the fixed body sections. The
example below shows one section:

```markdown
---
purpose: Primary checkout CTA — sole entry to checkout
role: button/primary
status: stable
updated: agent · 2026-07-08
---

## Constraints

Token-bound (do not restyle) · text localized · width fluid
```

- **Frontmatter.** `purpose` is required by convention. It says what the node is and
  what it is for. `role` is a design-system label like `button/primary`. `status` is
  `draft` | `stable` | `deprecated`, and defaults to `stable`. `updated` is provenance,
  as `agent · <date>`. All but `purpose` are optional.
- **Body.** The three fixed sections are `## Constraints`, `## Links` and `## Notes`, in
  that order. Skip any section you have nothing for. Do not invent new headings.
- Keep it to one screen of why. The soft budget is about 600 characters. Past that you
  are writing docs. Use `## Links` instead. The hard cap is 2 KB. A write over it
  is refused with a clean size error.
- Over-cap writes are read-only. The raw `set_plugin_data(figmabridge/context, …)`
  escape hatch is unopinionated, and it can store a value above the 2 KB cap. Such a
  value reads back faithfully, but it is read-only. A full-spec write-back through
  `update_node` is refused with the size error. Trim to ≤ 2 KB, or omit `context` to
  edit the rest of the node. An omitted `context` preserves the stored value.

---

## Combining variants — `combine_variants`

To create a component set (variants), create each variant as a separate component
first. Then combine them:

```json
{
  "componentIds": ["<id1>", "<id2>", "<id3>"],
  "name": "Button"
}
```

Those are the only params, plus an optional `parentId`. `parentId` defaults to the first
component's parent. The axes are not a param. They come from the component names.
Figma reads each name as `Property=Value`. So you name the three components above
`State=Default`, `State=Hover` and `State=Pressed` before the call. The set forms one
`State` axis. Multiple axes comma-separate the pairs: `Style=Primary, Size=Large`.

A name with no `=` packs its whole value into one anonymous axis. So the set does not
form a clean one-property-per-axis grouping. That case does not fail. The reply carries a
`warnings[]` entry naming every component whose name lacks the convention.

After the call, the result is a `COMPONENT_SET` node. It holds `COMPONENT`
children with `variantProperties` set. The reply's `variantAxes` reports the axes
Figma derived. Read it back to check that you got the grouping you meant.
An instance of the set carries a `variantProperties` field that selects which variant
appears.

Then give the set container room. A fresh set is a dashed frame that hugs its
variants flush against the border. Patch it with auto-layout and HUG sizing in one
call: `layout: {mode: 'H', pad: […], gap: …}` plus `sizing: ["HUG","HUG"]`. So the
variants sit clear of the dashed frame. Layout alone keeps the old FIXED height, and the
children reach past it. Set geometry is definition chrome. No screen instance moves
when it changes. The concrete padding and gap are a house value (`figma-bridge-prefs`).

---

## Limits

### `update_component` TEXT property binding — pass `targetNodeId`

`update_component` with `add: [{type: "TEXT", name: "Label", defaultValue: "x"}]` and no
`targetNodeId` creates the property definition. It leaves that property unbound to any
text node. `set_instance({ fileKey, nodeId, properties: {Label: "Revenue"} })` then
sets the property value on the instance object, but no text node changes.

**Fix:** bind it at creation. Add `targetNodeId: "<masterTextNodeId>"` to the `add`
entry. The entry also takes an optional `field`, which defaults to `characters` for TEXT:

```json
{ "name": "Label", "type": "TEXT", "defaultValue": "x", "targetNodeId": "<masterTextNodeId>" }
```

Checked live: with `targetNodeId` supplied, the property binds through
`componentPropertyReferences`. `set_instance({ properties: { Label: "Revenue" } })`
updates the visible text on every instance. Both the bare property name and
the full `Name#id` key work as the properties-object key.

**Checking the bind.** `get_node(masterTextNodeId)` returns
`componentPropertyReferences` on every node that carries one. So the map that comes back
is the proof the bind landed. Narrowing profiles (`minimal`, `layout`, `style`,
`text`) drop it. Read it back unnarrowed, or name it: `get_node(masterTextNodeId, { fields: ["componentPropertyReferences"] })`.

If you need the property unbound, use the compound-id override path described above.
The same path covers a component whose TEXT property was already added with no
`targetNodeId`.

### Deletes break bindings

`delete_variables` removes variables by id. It also removes whole collections. Removing
a collection cascades its variables. `delete_styles` removes local styles by id, or by
name plus type. A delete breaks every binding that pointed at the token or style, and
nothing warns you. Prefer `update_variables` / `update_styles` over
delete-and-recreate. See the rebind rule above.

### Rotated nodes — the size is true, the position is the bounding box

`size` on a rotated node is its own unrotated width and height. The read enriches
every node it returns complete with the real dimensions. So the axis-aligned bounding
box is not what you get back. A rotation inflates that box. A 30°-rotated 60×60 measures
about 82×82.

`position` is the other half, and it did not get the same treatment. It is derived
from the bounding box. So on a rotated node it is where that box starts, not where the
node's corner is. So the two fields describe different rectangles the moment
`rotation` is non-zero. A read omits `rotation` when it is 0, so its presence is the
flag. Never feed both into one geometry calculation there. For a true origin,
un-rotate, read, re-rotate.

### Off-canvas invalid profile

`get_node` may return an invalid or partial profile for a node positioned outside the
canvas. Handle that reply gracefully. Treat the profile as unknown. Ask the user to move
the node on-canvas.
