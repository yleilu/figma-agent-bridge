---
name: figma-design/grammar
description: Self-contained snapshot of the atom value formats used by the figma-agent-bridge tools. Load when writing or reading any color, font, gradient, effect, stroke, sizing, or constraint value.
---

# Value grammar reference

This is a self-contained snapshot of the atom formats the MCP tools use.
The canonical source is `docs/specs/expression-formats.md` in the repo. This copy
ships with the Claude Code plugin, because the spec file does not ship with it.

---

## Two output categories

| Category | What | Rendered as |
|---|---|---|
| **Struct** | composite with named fields | YAML in `inspect`; JSON in every other read |
| **Atom** | single leaf value | compact string (this grammar) — identical either way |

Structs hold atoms as field values. All atoms share one shape.

---

## The atom shape

```
[ style(Name) | var(Name) ]  value  [ { key=val, key=val } ]
```

Three parts, always in this order:

1. **Wrapper** (optional). `style(Name)` or `var(Name)` marks a design-system
   source. The resolved value always follows. Legal on every atom type.
2. **value**. One of: a bare **literal** (`8`, `#3B82F6`, `MULTIPLY`, `true`), a
   **tuple** (`[8,8,0,0]`, `[FILL,HUG]`), or a **head** (`kind(args…)`).
3. **`{ … }`** (optional). Optional/rare fields, comma-separated `key=val`.
   Omitted when empty. Always trailing.

A field that holds many atoms, `fills` for example, is an array of atoms. When a style
owns that field, the whole field is instead one reference atom. See **A styled field is a
reference, not a list**, below.

**Canonical form (what a read renders):** `{…}` trailing, head args unspaced
(`font(Inter,SemiBold,18)`), gradient stops spaced (`linear(135, #FF0000@0, #00FF00@100)`).
The parser also accepts inner-arg form and arbitrary whitespace.

`path()` and `stroke()` refuse an atom they cannot read. A missing fill rule
(`path(M 0 0 L 24 24)`) is `INVALID_PARAM`. A weight that is not a number
(`stroke(fat)`) is `INVALID_PARAM` too. The server raises the error before the write
reaches the document, and the message carries the canonical form. Neither head has a
literal half to keep. The data string holds the whole shape, and a weight that is not a
number is no weight. So a degrade would write nothing and call it success.

Everywhere else, state every positional arg the family section names. `font(Inter)` is
not `font(Inter,Regular,16)` with the blanks filled in. `linear(135)` is not a gradient
with default stops. A short atom lands as it stands, and the missing piece lands empty.
Take the canonical form from the family section below. Or take it from a read of a node
that already carries the value you want. A read renders the canonical form.

An engine refusal is the other case, and it degrades. A value that parses but that
Figma refuses lands the node, drops that one field, and reports Figma's own error on
`warnings[]`.

---

## Paints — `fills[]`, `strokes[]`

| Variant | Form |
|---|---|
| solid | `#3B82F6` · `#3B82F680` · `solid(#3B82F6)` · `rgba(59,130,246,0.5)` |
| linear gradient | `linear(135, #FF0000@0, #00FF00@50, #0000FF@100)` — a stop may carry a binding: `linear(135, var(brand/violet)#7C5CFF@0, var(brand/cyan)#22D3EE@100)` |
| radial gradient | `radial(#FFFFFF@0, #00000000@100)` |
| angular gradient | `angular(#FF0000@0, #00FF00@33, #0000FF@66)` |
| diamond gradient | `diamond(#FF0000@0, #0000FF@100)` |
| image | `image(HASH)` — write also accepts `image(url)` |
| video | `video(HASH)` |
| pattern | `pattern(componentId)` |

Notes:
- `solid()` is optional. A bare hex color is a solid paint.
- Color: `#RRGGBB` and `#RRGGBBAA`. Hex is always uppercase, 6 or 8 chars, with no
  shorthand. The write accepts `rgb(r,g,b)` and `rgba(r,g,b,a)`, where a = 0–1.
- Gradient stops: `#color@percent`, optionally wrapper-bound. On write
  `var(Name)#color@percent` binds that stop's color to the named variable.
  A read renders the wrapper per stop. A name that resolves to nothing degrades to
  the literal with a warning naming the stop, like every `var()`. Angle is
  linear-only. The angle is the first arg. Radial, angular and diamond carry no angle.
  Non-trivial geometry goes in `{tf=[a,b,c,d,e,f]}`.
- `image(url)` is write-only sugar. A read always renders `image(HASH)`.
- `{…}` keys for any paint: `op=` (paint opacity), `blend=` (blend mode),
  `vis=false` (hidden). Image/video extras: `scale=` (FILL/FIT/CROP/TILE), `rot=`,
  `tile=`, `filter=`.
- A paint style owns the whole field, so a styled `fills` is not an array at all:
  `fills: style(Glass/Fill)[#141B2E99]` (below).

---

## Effects — `effects[]`

| Variant | Form |
|---|---|
| drop shadow | `shadow(x,y,radius,color)` — e.g. `shadow(0,4,8,#00000040)` |
| inner shadow | `inner-shadow(0,2,4,#00000020)` |
| layer blur | `blur(radius)` — e.g. `blur(10)` |
| background blur | `bg-blur(20)` |

`{…}` keys: `spread=`, `blend=`, `vis=false`, `behind=true` (show behind node).

An effect style owns the whole field: `effects: style(AB/Blur)[bg-blur(24)]`. The
field is never a style beside literal siblings (below).

---

## Typography — `font`

```
font(Inter, Semi Bold, 18)
font(Inter, Semi Bold, 18, {lh=24, ls=0.5})
style(Heading/H1)font(Inter, Bold, 32)
```

- Positional: `Family, Style, Size` (px).
- `Style` is Figma's `fontStyle` field (e.g. `Regular`, `Medium`, `SemiBold`, `Bold`,
  `Italic`, `Bold Italic`).
- The `Style` value must match the family's registered style name exactly. Some
  families space it. Inter registers `Semi Bold`, not `SemiBold`. `list_fonts` returns the
  registered names.
- `{…}` keys: `lh=` (line height, `24` px or `150%`), `ls=` (letter spacing, px).
- `style(Name)` wrapper, then the resolved `font(...)`. The resolved value always
  trails the wrapper.

---

## Stroke geometry — `stroke`

`strokes[]` holds the stroke paints. Each one is a paint atom. Stroke geometry is a
separate atom:

```
stroke(2)
stroke(2, {align=INSIDE, cap=ROUND, join=MITER, miter=4, dash=[4,4]})
stroke([2,0,2,0])        # per-side weights [top, right, bottom, left]
```

- Positional = uniform weight (number) or `[t,r,b,l]` tuple for per-side.
- `{…}` keys: `align=` (CENTER/INSIDE/OUTSIDE), `cap=`, `join=`, `miter=`,
  `dash=[…]` (arbitrary-length dash pattern).

---

## Vector geometry — `vectorPaths[]`

SVG path data for a VECTOR node. `path()` requires both arguments, fill rule first:

```
path(NONZERO,"M 0 0 L 24 24 L 0 24 Z")
path(EVENODD,"M0 0 L100 0 L100 100 Z"){corners=[0:12,2:4]}
```

- Fill rule: `NONZERO` | `EVENODD` | `NONE`.
- Data: the SVG path string, in double quotes. A comma inside it is a separator like a
  space, and the write normalizes it to a space. So data copied straight out of an SVG
  file lands as written. The write normalizes `H`, `V`, `S`, `T` and `A` too. Figma's
  converter refuses all five. Each one is pure syntax sugar over a command Figma takes.
  `H`/`V` become `L`. `S`/`T` become `C`/`Q` with the mirrored control point. An arc
  becomes cubics. So the write runs the rewrite rather than returning a refusal you could
  only answer by doing it yourself. Data with none of them passes through unchanged.
- The field is an array: `vectorPaths: [path(…), path(…)]`. Both `create_node` and
  `update_node` write it. So the `vectorPaths` a read renders is writable back verbatim
  everywhere except inside an INSTANCE. On an update the assignment rebuilds the
  node's network and resizes the node to the new path bounds. So the write applies a
  `size` in the same patch after the geometry. The assignment also walks the node to the
  path minimum. So `position` translates the frame the data already set
  (`final = stated + that walk`) rather than replacing it.
- Vector geometry is SEALED in an instance. Figma allows no vector-data override
  there. It allows none on the instance, and none on its nested VECTOR sublayer, however
  the id is spelled.
  `update_node` on `I<instance>;…;<vector>` returns *"This property cannot be overridden in an instance: vector-data"*.
  This is the one field the compound-id override route cannot carry. It is worth knowing
  BEFORE you model with it. A read of an instance's vector child happily renders
  `vectorPaths`, so the round-trip looks open.
  Shape that varies per instance is a variant of a COMPONENT_SET, or content placed
  through a SLOT. It is not an override. Text, fills and strokes all override normally.

Per-point detail rides in the `{…}` channel, sparsely. Three index-keyed lists name
only the points that differ from the node's own value:

| Key | What it sets | Values |
|---|---|---|
| `corners=` | per-point corner radius | a number — `corners=[0:12,2:4]` |
| `caps=` | per-point `strokeCap` | NONE / ROUND / SQUARE / ARROW_LINES / ARROW_EQUILATERAL |
| `joins=` | per-point `strokeJoin` | MITER / BEVEL / ROUND |

The index is zero-based into the path's own points, in the order the data string visits
them. Each key has a node-level twin on `stroke(…)`, and exactly one of the two is
authoritative. When the points disagree, `stroke(…)` omits that key. The per-point
list then carries the whole truth. The keys are read and written only while
`vectorPaths` holds a single entry. With several entries the index cannot name a point.
So the read drops them with a warning, and a write is refused the same way.

Forget the fill rule and the server refuses the atom. `path(M 12 0 L 24 24 Z)` is
`INVALID_PARAM`, and the message carries the canonical spelling. The data string holds
the whole shape, so there is nothing to keep. Data that parses but that Figma
refuses is the engine refusal instead. `path(NONZERO,"not path data")` is such a value.
The node lands, `vectorPaths` drops, and `warnings[]` names Figma's own error. A node
type that carries no path data warns as well, rather than dropping the geometry in
silence.

---

## Geometry — corner radius, sizing, constraints

| Field | Form |
|---|---|
| corner radius | `8` (uniform) · `[8,8,0,0]` (TL,TR,BR,BL) |
| sizing | `[FILL,HUG]` — `[horizontal, vertical]`; values: FIXED / HUG / FILL |
| constraints | `[MIN,STRETCH]` — `[horizontal, vertical]`; values: MIN / MAX / CENTER / STRETCH / SCALE |

The `var()` wrapper applies uniformly: `var(radius/medium)8`.

---

## Scalars & enums

Bare literals: `opacity` `0.5` · `rotation` `45` · `blend` `MULTIPLY` ·
`visible` `true` · `clipsContent` `false`. All wrappable: `var(token/x)0.5`.
The node-level field is `blend`. `blendMode` is Figma's own name for it, and a paint
or effect entry carries `blendMode` internally.

---

## `var()` and `style()` rules

- Both wrap any atom, and the resolved literal always follows the wrapper. A
  wrapper with no value is an error on both faces. `fills: [var(surface/2)]` is one
  example. The wrapper names the binding, and the literal is the value. The one form
  that is not this is a bare `style(Name)`. It stands as the whole content of `fills`,
  `strokes`, `effects` or `grids`. That is a **reference** to the style that owns the
  field, and the style supplies the value (next section).
- Both wrappers name their source: `style(Brand/Primary)` and `var(radius/medium)`,
  never an opaque id. The name is what you reason with and what you would write back.
- A wrapper with a value BINDS on write, and the pair round-trips. Write back the
  `var(surface/2)#141B2E` a read returned. The write applies the literal and then binds
  by name. `var(Name)` binds the field to that variable. `style(Name)` applies the local
  style of that category. Literal first, binding second. The literal is what remains
  if the binding cannot be made. A binding that lands governs the value from then on.
  So a read-modify-write keeps the binding it was shown instead of flattening it to a
  literal.
- A name that resolves to nothing degrades, never aborts. With no such variable or
  style, the write applies the literal and one `warnings[]` entry says so
  (`var(surface/2): no variable with that name — literal applied unbound`). A
  missing token costs a binding, never the write. Binding is by name only. The grammar
  never accepts an id inside a wrapper. A styled-field reference has no literal
  to keep, so there an unresolvable name is an error instead (next section).
- **Where a wrapper binds:** `var()` binds `fills[]` and `strokes[]`. It binds
  gradient stops, per stop, inside the gradient head. It binds a uniform `stroke(…)`
  weight and a uniform `radius`. It binds the layout spacing scalars. The layout
  spacing scalars are `layout.gap` (with its GRID spellings
  `rowGap` / `colGap`) and each of the four `layout.pad` sides. `style()` binds
  `fills`, `strokes`, `effects`, `grids` (as the whole field) and `text.font`. Both
  wrappers bind `text.color`.
  Anywhere else the literal still lands and a warning names what could not be bound.
  That includes the three the grammar splits finer than Figma's binding surface does.
  Those three are per-range `text.runs[].color`, per-corner `radius` (`[8,8,0,0]`), and
  per-side stroke weight (`stroke([0,0,1,0])`).
- Spacing binds per slot, the way paints bind per entry. A `var()` on `gap` wraps
  the number: `layout: {gap: var(space/8)8}`. `pad` binds per side, by
  position, because Figma holds each padding side as its own field.
  `pad: [var(space/8)8, 16, var(space/8)8, 16]` binds top and bottom, and leaves left
  and right literal. A read renders every wrapper it finds, an all-zero `pad` included
  when a side is bound. Dropping it would drop the binding sitting on it. A
  layouted node always renders `gap`, both grid gaps included, and `0` included. A
  zeroed gap can never read as unset. Writing
  that struct back applies the number and re-establishes the binding.
  One pair is refused at every write door. `align: ["SPACE_BETWEEN", …]` with a
  variable-bound `gap` is self-contradictory. Space-between means Figma owns the
  spacing. The error names the recovery (`bind_variable {clear: true}` on the gap,
  then write). A literal gap beside SPACE_BETWEEN is fine. A `style()`
  on a spacing scalar finds no route and warns. A style cannot own one. A
  spacing leaf that states no number is `INVALID_PARAM`, canonical spelling in the
  message.
- `bind_variable` and `apply_style` are still the explicit route. They bind a
  field a write is not otherwise touching. They are also the route for
  `bind_variable`'s collection-mode pin.
- Every node a read returns complete carries its wrappers. Those nodes are the node
  you asked for and, within `depth`, its descendants. A read does not flatten a
  descendant's `style(Brand/Primary)` to `#0A84FF`. So you can edit deep in a tree
  without a second read to discover what was bound.

---

## A styled field is a reference, not a list

Figma holds one style link per field slot, and a node has five slots: fill,
stroke, effect, text and grid. Those are the five `apply_style` names. Each slot has
one owner, exclusively. A style owns the whole field, or the field is literal. A write
that assigns the field directly detaches the style. That is Figma's own behaviour. The
slots are independent. So a paint style on `fills` and an effect style on `effects` at
the same time is ordinary. A TEXT node's `text.color` is its first fill. So `fills` and
`text.color` are two spellings of one slot, not two.

The four array fields are `fills`, `strokes`, `effects` and `grids`. They have exactly
two write forms:

```
effects: style(AB/Blur)                             # a reference — the style IS the field
effects: [bg-blur(24), shadow(0,8,24,#00000066)]    # a list of literals
```

A reference may carry the resolved list a read appends to it.
`effects: style(AB/Blur)[bg-blur(24)]` is such a write. It means exactly what the bare
reference means. The list rides with the reference, and the write never applies it as
literals. That is what makes a read writable verbatim.

**Write sugar**: write-only, and a read always renders the reference. Four array
spellings state one owner and normalise to the reference. So a spec written against
the older grammar still lands:

```
[style(AB/Blur)bg-blur(24)]                                 # the lone atom
[style(AB/Blur)]                                            # bare, in a one-entry array
[style(AB/Blur)[bg-blur(24)]]                               # the read form, array-wrapped
[style(AB/Blur)bg-blur(24), style(AB/Blur)shadow(0,8,24,#00000066)]   # every entry, SAME name
```

The write names a ride-along list that differs from the style. It does not obey that
list. The style governs, so its own content lands either way. One `warnings[]` entry
says what did not:
`style(AB/Blur) owns effects — it supplies [bg-blur(24)], so the 1 extra effect written beside it was not applied; …`.
It is a warning, never a refusal. Writing a read back verbatim never fires it.

The server refuses four inputs. It raises `INVALID_PARAM` before anything reaches the
document. The four are:

1. a `style()` entry beside literal siblings in one field.
2. two or more different `style()` names in one field. Same-name entries are the
   sugar above. This covers the cross-field spelling too, a different style on `fills`
   and on `text.color` of one TEXT node.
3. a name that resolves to a style of the wrong type for the slot. A paint style
   named on `effects` is one. An effect style named on `fills` is another.
4. a name that resolves to nothing.

Rules 1 and 2 are the mix the slot cannot hold, and the error teaches the fix:
`a style owns the whole effects list — use a style containing every effect you want, or write them all as literals (a style cannot be combined with literal siblings)`.
Rules 3 and 4 are where a reference departs from the degrade rule above. A
wrapper on a literal still has that literal, and a reference has none. So degrading
would write nothing at all and call it success.

A read renders the reference with its resolved list, brackets always:

```yaml
fills: style(Glass/Fill)[#141B2E99]
effects: style(AB/Stack)[bg-blur(24), shadow(0,8,24,#00000066)]
```

A read renders a one-entry list for a style that holds one effect. So the parser parses
the form unconditionally, and never sniffs it. No entry inside the list carries a
wrapper of its own. The read names the style once, outside, and that style is the source
of all of them. So a bare hex in there is a styled value, not a hardcode. An unstyled
field is the array of atoms it has always been.

**What this does not change.** `text.font` is the text slot, and a text style resolves
to a single font atom. So it keeps the scalar shape it has always had:
`style(Heading/H1)font(Inter,Bold,32)`, no brackets, and no reference form. The
resolved atom is required there. `text.color` is the same shape. It is the text
node's first fill. `var()` is untouched everywhere. A variable binds one paint, so
it wraps an entry, and several entries may each carry their own:
`fills: [var(surface/2)#141B2E, #FFFFFF20]`. A `style()` names the owner of a field.
A `var()` names the source of an entry.

---

## Node struct fields (inspect / get_node)

The struct wrapping atom values. Shown as `inspect` renders it: YAML, the one
YAML reader. `get_node` and `get_nodes` return the same fields with the same
atom strings, serialized as JSON. Only the container differs, never an atom.

```yaml
type: FRAME
name: Card
id: "12:34"
size: [320, 180]
fills:
  - solid(#FFFFFF)
  - linear(135, #3B82F6@0, #1D4ED8@100){op=0.08}
stroke: stroke(1, {align=INSIDE})
strokes:
  - '#E5E7EB'
effects: style(Elevation/Card)[shadow(0,4,12,#0000001A)]
radius: 12
layout: {mode: V, gap: 8, pad: [16,16,16,16], align: [MIN, MIN]}
sizing: [FIXED, FIXED]
constraints: [MIN, MIN]
children:
  - type: TEXT
    name: Title
    text:
      content: "Monthly report"
      font: style(Heading/H3)font(Inter,SemiBold,18){lh=24}
      color: '#111827'
  - type: TEXT
    name: Caption
    text:
      content: "Updated today"
      font: font(Inter,Regular,13)
      color: '#6B7280'
```

`fills` and `effects` above are the two shapes a styleable field takes. One shape is a
literal array. The other is the style that owns the field, with the list it resolves to.

Key struct fields:
- **`layout`**: `{mode: H|V|NONE|GRID, gap, pad: [t,r,b,l], align: [primary, counter],
  wrap, rows, cols, rowGap, colGap, rowSizes, colSizes}`. `gap`, `align` and `wrap` are
  H/V-only. The six grid keys are GRID-only. `gap`, `rowGap`, `colGap` and each `pad`
  entry are number atoms, so a bound one carries its `var()` wrapper:
  `gap: var(space/8)8`.
  **`rowSizes` / `colSizes`** size the tracks one by one. Each holds a list of track
  atoms in CSS-grid's own vocabulary. `1fr` is a fraction of the free space, and bare
  `fr` means one. `240px` is a fixed track, and bare `240` is the same. `hug` sizes a track to
  its content. They describe tracks that already exist. So set `rows` / `cols` to the
  count you mean. Naming more applies the ones that fit and warns.
- **`cell`** (a direct child of a GRID frame): `{row, col, rowSpan, colSpan,
  align: [horizontal, vertical]}`. `layout` is what a node does to its children.
  `cell` is what its parent's grid does to it. `row` / `col` are 0-based cell anchors.
  The spans are positive integers. `align` is `MIN`/`CENTER`/`MAX`/`AUTO` per axis.
  This is the classic shell:

  ```yaml
  layout: {mode: GRID, rows: 3, cols: 3, rowSizes: [64px, 1fr, 1fr], colSizes: [240px, 1fr, 1fr]}
  # children:
  #   Header  cell: {row: 0, col: 0, colSpan: 3}
  #   Sidebar cell: {row: 1, col: 0, rowSpan: 2}
  #   Main    cell: {row: 1, col: 1, rowSpan: 2, colSpan: 2}
  ```

  On a child whose parent is not a GRID, the Figma plugin ignores it. The reply says
  so. At most one node holds a cell. An occupied anchor, an overlapping span, or a span
  past the last track is refused per key with a warning. The rest of the write still
  lands. A read states `row` / `col` on every grid child. That is the only record of
  where it is. A read states a span only past `1`, and an align only past `AUTO`.
- **`text`**: `{content, font, color, align, valign, decoration, case, runs}`.
  Line height and letter spacing are on the `font(...)` atom (`{lh=, ls=}`), not
  separate top-level keys.
- **`sizing`**: `[horizontal, vertical]` atom (FIXED/HUG/FILL).
- **`layoutPositioning`**: `AUTO` | `ABSOLUTE` (child's flow participation).
- **`componentProperties`** (INSTANCE): current property values, read-only.
  Set them with `set_instance`, which validates each against the component's
  definitions. Same for `variantProperties`, and for `id`, which Figma assigns.
  Echoing them back in a spec is safe. The write ignores them, and does not apply them.
- **`overrides`** (INSTANCE): structured delta from main component.
- **`component`** (INSTANCE): `{id}` for local, `{key}` for library/published.

---

## Tree reading model

Tree reads use **depth + budget + truncation receipt**:
- At the depth boundary a node becomes a stub `{id, name, type, size?, childCount}`.
  A read carries `size`, and never invents it. A node the file holds no measured size
  for, a PAGE for example, omits `size` rather than padding `[0, 0]`.
- A budget cap prevents wide nodes from overflowing context.
- `truncated: [{id, childCount}]` names what was cut. The first kind is a node dropped
  from the view outright, whatever it held. The second is a node returned as a stub
  whose subtree was cut. A collapsed leaf cut nothing and earns no entry. Drill into
  those ids, don't re-scan.

Flat list reads (`get_styles`, `get_variables`, search results) use an **opaque cursor**
for pagination, not depth/budget.
