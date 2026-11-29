---
title: figma-agent-bridge Spec — Expression Formats
created: 2026-06-22T17:00:00+08:00
tags:
  - spec
  - figma-bridge
  - expression-formats
type: spec
related:
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/specs/tool-surface]]"
---

# Expression Formats

## Requirements

### Purpose
This spec obeys [[figma-bridge/docs/principles|the principles]]: principle 11 (one expression grammar and one
source of truth), principle 4 (a symmetric facade) and principle 7 (token efficiency). It defines the value grammar
that the inspect view renders and that the write face accepts: structs as YAML, and atoms as compact
strings.

### Intent
1. A read must render each value compactly enough that an agent can read a whole design tree within
   its context budget.
2. Each value must take one of two forms: a struct that renders as YAML, or an atom that renders as
   one compact string in one shared shape. An agent then learns the pattern once and reads each
   value type.
3. Each value that a read renders must be writable verbatim, and a write-back of an unchanged read
   must change nothing.
4. The grammar must keep one vocabulary on both faces. A read renders only the spellings that a
   write accepts, and a wrapper names its design-system source by name, never by its runtime id.
5. An atom that does not parse must fail with `INVALID_PARAM` before the write reaches the Figma
   plugin, with a message that teaches the canonical form. The server must never guess at such an
   atom.
6. A write must never be silent about a part that it could not apply. When Figma refuses a value
   that parses, or when a wrapper or a binding cannot apply, the write must land the rest and report
   one `warnings[]` entry for each part that did not land.
7. A create that names no `fills` or `strokes` must keep the Figma default for that node type. An
   empty array must clear the default and stay distinct from an absent key.
8. Each create call must report, in one aggregated `warnings[]` line, how many nodes kept a Figma
   default, on which type and field, and the empty array that clears the default.
9. A wrapper that carries a value must bind on write: the literal applies first, then the binding.
   The inline path to a design-system token then costs no extra call.
10. A styleable array field must have one owner: a style reference or a list of literals, never
    both. The server must refuse each input that names more than one owner, or a reference that
    cannot resolve, so that no write drops half of a request.
11. When a write carries a list beside a style reference and the list differs from the content of
    the style, the write must report one warning and never refuse. A verbatim write-back must stay
    silent.
12. A read must render the wrappers on each node that it returns complete, the descendants within
    `depth` included, so that no descendant looks writable with a flattened binding.
13. An absent field in a read must mean the default value of that field, never that the read did not
    project the field.
14. A read must never present a value that the engine does not maintain as a live value.
15. A read must report each piece of state that it could not represent and each node that it could
    not reach, instead of a result that looks complete.
16. A read must state the cell anchor of each grid child, so that a read-modify-write never
    re-places the grid.
17. A read of a vector must carry the corner radius, the stroke cap and the stroke join of each
    point that differs from the node default, so that the agent never receives a shape that the file
    does not have.
18. The write face must convert each SVG path command that Figma refuses into commands that Figma
    accepts. Path data with no such command must reach Figma byte for byte.
19. A created node must land where its spec puts it: path data at its own coordinates in the parent,
    and an absolute child at its stated position in the final box of its parent.

## Design

### Why this format exists

Serves intents 1 and 3.

This is the **inspect / view** representation (principle 6). Its job is to let an
agent read a whole design tree within its context budget. A verbose tree would
overflow context and force the agent to save-to-file and read in chunks. So every
value is encoded as compactly as it can be, and the encoding stays learnable.

The **write** side (`create_node` / `update_node`) has no such pressure. It
creates one node or subtree, not a whole document. So it is a separate, more
explicit representation, and it may express friendlier notations (e.g.
`rgba(...)`). The two are semantically round-trippable. The same values are
expressible both ways. But their syntax can differ. The view is deliberately
lossy where the edit form is faithful. See principle 6.

### Two categories

Serves intent 2.

Everything an agent reads is one of two things:

| Category | What it is | Rendered as | Examples |
|---|---|---|---|
| **Struct** | a composite with named fields | **YAML** (readable; prior research shows YAML reads best for agents) | the node, `layout`, `text` |
| **Atom** | a single leaf value | a **compact string** (the atom grammar below) | paints, gradients, font, effects, stroke, radius, sizing, constraints, scalars |

- Structs hold atoms as their field values. A `text` struct's `font:` and
  `color:` are atoms. A few **plain-string scalar fields** are not atom-grammar
  values: `name`, `id`, `text.content` and `context`.
- Style tokens resolve to atoms. A named style is the `style(...)` wrapper
  with its resolved value following. That value is one atom on a scalar slot. On
  a styleable array field it is the whole list the style supplies (**A styled
  field is a reference, not a list**).
- All atoms share one shape. So an agent learns the pattern once and can read
  any value type. The write side can express any value type too.

### The atom shape

Serves intents 2, 4, 5 and 6.

```
[ style(Name) | var(Name) ]  value  [ { key=val, key=val } ]
```

Three parts, the same for every atom:

1. **Wrapper** (optional, universal). `style(Name)` or `var(Name)` marks a
   design-system source. The resolved value always follows, so the agent sees
   both the source and the appearance. A wrapper is legal on every atom: color,
   font, radius, anything. There are no special cases.
2. **value** takes one of three forms, below. This is the compact core.
3. **`{ … }`** (optional, universal). It is the one channel for optional or rare
   fields, on any atom. It is omitted when empty, so the common case stays terse.
   It holds comma-separated `key=val` entries.

**value** is exactly one of:

- a **literal**. A literal is a number, a hex color, an enum or a boolean: `8`,
  `#3B82F6`, `MULTIPLY`, `true`.
- a **tuple**. A tuple is a fixed positional group in brackets: `[8,8,0,0]`,
  `[FILL,HUG]`, `[MIN,STRETCH]`.
- a **head**. A head is `kind(positional, …)` for structured values:
  `linear(...)`, `font(...)`, `shadow(...)`, `stroke(...)`.
- a **resolved list**. A resolved list is `[atom, atom, …]`, the entries a style
  supplies. It is legal only after a `style()` wrapper on one of the four
  styleable array fields: `fills`, `strokes`, `effects` and `grids`. Example:
  `style(AB/Blur)[bg-blur(24), shadow(0,8,24,#00000066)]`.

The field decides how a bracketed value reads, which is why the two bracket forms never
compete. The four styleable array fields have no tuple-valued atoms, so a bracketed group after a
`style()` there is the resolved list. Every field whose value IS a tuple is not styleable:
`radius`, `sizing`, `constraints` and a per-side `stroke([t,r,b,l])`. So
`radius: style(Foo)[8,8,0,0]` is a wrapper on a tuple. It is read as one, and the scope rule below
warns on it. No field admits both readings.

A field that holds many atoms, `fills` for example, is a YAML array of atoms.
When a style owns that field, the field is instead one atom that names the style.
The list the style resolves to follows that atom (**A styled field is a
reference, not a list**).

> **Canonical rendering (what the view renders) vs. what the parser accepts.** The view
> renders `{…}` as a trailing block: `font(...){lh=24}`. It renders head args unspaced:
> `font(Inter,SemiBold,18)`, `shadow(0,4,8,#00000040)`. Gradients are the exception, and the view
> spaces their stops: `linear(135, #FF0000@0, #00FF00@100)`. The view separates `{…}` keys by a
> comma and a space. It separates the entries of a resolved list the same way, inside its brackets:
> `style(AB/Blur)[bg-blur(24), shadow(0,8,24,#00000066)]`. A tuple stays unspaced: `[8,8,0,0]`. The
> parser also accepts and normalizes the inner-arg form (`font(Inter,SemiBold,18,{lh=24})`),
> arbitrary whitespace, and write-only sugar (`rgb()`/`rgba()`/`solid()`/`image(url)`). But a read
> always renders the canonical form, so `renderAtom(parseAtom(s))` is stable. The examples in the
> sections below mix the spaced inner-arg form for readability. The canonical form is the one
> stated here, and it round-trips.

An atom that does not parse is refused, never guessed at. A string whose head is
known but whose required pieces are missing or malformed is `INVALID_PARAM`. For example, a
one-argument `path(M 0 0 L 24 24)` has no fill rule, and a `stroke(fat)` has a weight that is not a
number. The server raises the error before the write reaches the Figma plugin. The message teaches
the canonical form, not only the failure. A malformed atom has no literal half, so a degrade would
have nothing to write. The same reasoning makes an unresolvable bare `style()` reference an error
rather than a warning. An **engine refusal** is the other case, and it degrades. A value that
parses but that Figma refuses lands the node, drops the field, and reports one `warnings[]` entry
naming the engine's own error (principle 10). `path(NONZERO,"not path data")` is such a value.

### Atom reference

Serves intents 2, 4, 6, 7, 8 and 10.

Every variant of every family below is the same `kind(...){…}` shape, or a bare
literal or tuple. Each family lists its own `{…}` keys. Those keys hold the long
tail, so the core stays short.

#### Paints — `fills[]`, `strokes[]`

| Variant | Form |
|---|---|
| solid | `#3B82F6` · `#3B82F680` · `solid(#3B82F6)` · `solid(rgb(0,0,0))` · `rgba(59,130,246,0.5)` |
| linear gradient | `linear(135, #FF0000@0, #00FF00@50, #0000FF@100)` |
| gradient stop, bound | `linear(135, var(brand/violet)#7C3AED@0, var(brand/cyan)#22D3EE@100)` |
| radial gradient | `radial(#FFFFFF@0, #00000000@100)` |
| angular gradient | `angular(#FF0000@0, #00FF00@33, #0000FF@66)` |
| diamond gradient | `diamond(#FF0000@0, #0000FF@100)` |
| image | `image(HASH)` · write also `image(url)` |
| video | `video(HASH)` |
| pattern | `pattern(sourceNodeId){shape=RECT, tile=1, gap=[0,0], align=CENTER}` |

- **Solid:** `solid()` is optional. A bare color is a solid paint. The color
  notations are `#RRGGBB`, `#RRGGBBAA`, `rgb(r,g,b)` and `rgba(r,g,b,a)`, where
  a = 0–1. The view renders hex, the most compact notation. The write parser
  accepts all of them.
- **Gradients:** `linear`'s first arg is the angle in degrees. That angle is
  derived from Figma's `gradientTransform`. Angle is linear-only. `radial`,
  `angular` and `diamond` carry no angle. The build side never converts an angle
  back to a transform for them. Non-trivial geometry for any gradient goes in
  `{tf=[a,b,c,d,e,f]}`. Stops are `#color@percent`.
- **`{…}` keys (any paint):** `op=` is the paint opacity. `blend=` is the blend
  mode. `vis=false` marks a hidden paint. On a SOLID, `op=` is the same channel
  as the colour's alpha. The reason is Figma's `SolidPaint`: it carries an RGB
  colour and one opacity, and has no separate colour alpha. `#RRGGBBAA` and
  `{op=}` are two spellings of that one channel, and a read renders the compact
  hex form. On a gradient or an image, the paint's opacity is genuinely distinct
  from the stop or pixel alpha. An image or a video also takes `scale=`
  (FILL/FIT/CROP/TILE), `rot=` (0/90/180/270), `tile=` (scaling factor) and
  `filter=` (exposure/contrast/…). Non-trivial gradient geometry goes in
  `tf=[a,b,c,d,e,f]`.
- **Pattern:** a pattern tiles a source node across the shape. Figma marks four
  fields required, so the grammar always renders them. The grammar supplies a
  default when a write omits one. `shape=` is the tile shape: `RECT` (default),
  `HEX-H` or `HEX-V`. `tile=` is the scaling factor, default `1`, the same key
  and meaning as an image's. `gap=[x,y]` is the spacing between tiles, default
  `[0,0]`. `align=` is the horizontal alignment: `START`, `CENTER` (default) or
  `END`. The Figma boundary refuses a pattern paint that misses any of them, so
  a partial pattern is never valid.

  > The Figma runtime refuses `PATTERN` outright, and a write will fail.
  > `@figma/plugin-typings` declares `PatternPaint`, unchanged across 1.123–1.132.
  > This grammar matches it field for field. But the app validates fills against a
  > discriminator that omits `PATTERN` and includes `SHADER`. The error is
  > *"Invalid discriminator value. Expected 'SOLID' | 'SHADER' | 'GRADIENT_*' | 'IMAGE' | …"*.
  > The refusal is at the type, before any field check, so a complete paint fails
  > exactly like a partial one. The form above stays specified because it is
  > Figma's published contract. It is also what the surface will render the moment
  > the runtime accepts it.
- **Image source (write asymmetry):** the view always renders `image(HASH)`. The
  write parser also accepts `image(url)`. The server creates the hash with
  `createImageAsync`, deduped by URL. The `create_image(url|bytes)` tool is the
  explicit path for raw bytes and for pre-creating a reusable hash. Like
  `rgba()`, `image(url)` is write-only. A read always renders `image(HASH)`, so
  it round-trips.

A create that names no `fills` or `strokes` inherits Figma's default for that type. Omitting
the key is not the same as asking for nothing. Figma's own create APIs return a painted node, and the
bridge does not override that. A designer who draws the same shape by hand would also get what a
spec leaves unsaid:

| Type | Default when the key is absent |
|---|---|
| `FRAME` | `fills: [#FFFFFF]` |
| `RECTANGLE` · `ELLIPSE` · `STAR` | `fills: [#D9D9D9]` |
| `TEXT` | `fills: [#000000]` |
| `VECTOR` · `LINE` | `strokes: [#000000]` |

And the create SAYS which nodes it applied to (B86). The table above is not enough on its own. An
agent reads it before the build, and the build meets the default during the build. `create_node` and `create_tree` therefore carry one
aggregated `warnings[]` line per call. The line names how many nodes kept a default, and on which
type and field. It also names the empty array that clears the default. The bridge neutralises
nothing. One line per call, not per node. Sixteen unstated frames are one
sentence with a count.

Pass an empty array to mean none. `fills: []` and `strokes: []` clear the default, and they are
distinct from an absent key. That distinction is the only way to say "deliberately unpainted". So
neither side of it may be collapsed into the other. The defaults round-trip. A read returns what
the node actually carries, and writing that back reproduces it.

A paint style owns the field, so a styled `fills` or `strokes` is not an array at all. It is the
scalar reference `fills: style(Glass/Fill)`. A read renders that reference with the list the style
resolves to: `fills: style(Glass/Fill)[#141B2E99]`. Full contract: **A styled field is a
reference, not a list**.

#### Effects — `effects[]`

| Variant | Form |
|---|---|
| drop shadow | `shadow(0,4,8,#00000040)` — `x,y,radius,color` |
| inner shadow | `inner-shadow(0,2,4,#00000020)` |
| layer blur | `blur(10)` — radius |
| background blur | `bg-blur(20)` |

- **`{…}` keys:** `spread=`, `blend=`, `vis=false`, `behind=true` (show-behind-node).

An effect style owns the whole field. A styled node reads
`effects: style(AB/Blur)[bg-blur(24)]`. The field is never a style beside literal siblings. The
grammar refuses that shape rather than writes it (**A styled field is a reference, not a list**).

#### Typography — `font`

```
font(Inter, SemiBold, 18)
font(Inter, SemiBold, 18, {lh=24, ls=0.5})
style(Heading/H1)font(Inter, Bold, 32)
```

- The positional args are `Family, Style, Size`. `Style` is Figma's `fontStyle`.
  `Size` is in px.
- **`{…}` keys:** `lh=` is the line height, `24` px or `150%`. `ls=` is the
  letter spacing, in px. This is the one font grammar. The former separate
  style-creation variant is just `font(...)` with `lh` and `ls` supplied.

#### Stroke geometry — `stroke`

`strokes[]` holds the stroke's paints, the paint atoms above. The stroke's
geometry is one atom. That atom consolidates the weight, align and dash fields,
which were formerly scattered:

```
stroke(2)
stroke(2, {align=INSIDE, cap=ROUND, join=MITER, miter=4, dash=[4,4]})
stroke([2,0,2,0])          # per-side weights [top,right,bottom,left]
```

- The positional arg is either a uniform weight, which is a number, or a
  `[t,r,b,l]` tuple for per-side weights.
- **`{…}` keys:** `align=` (CENTER/INSIDE/OUTSIDE),
  `cap=` (NONE/ROUND/SQUARE/ARROW_LINES/ARROW_EQUILATERAL), `join=` (MITER/BEVEL/ROUND),
  `miter=`, `dash=[…]` (arbitrary-length dash pattern).

`cap=` and `join=` describe the whole node. A node whose individual points disagree has no single
value for them, so `stroke()` omits the key here. `path()`'s per-point list says what each point
does.

One vocabulary, and it is the Figma Plugin API's. Figma names two cap values differently in its
REST export. That export names them `LINE_ARROW` and `TRIANGLE_ARROW`. The Figma Plugin API calls
the same two caps `ARROW_LINES` and `ARROW_EQUILATERAL`. A read normalizes to the Figma Plugin API
spelling, because that is the only spelling a write accepts. REST's own spelling would return a
value this same grammar refuses. An arrow is the commonest cap there is (principles 5 and 11).

#### Geometry literals & tuples

| Field | Form |
|---|---|
| corner radius | `8` (uniform) · `[8,8,0,0]` (`[TL,TR,BR,BL]`) |
| sizing | `[FILL,HUG]` (`[horizontal,vertical]`; values FIXED/HUG/FILL) |
| constraints | `[MIN,STRETCH]` (`[horizontal,vertical]`; MIN/MAX/CENTER/STRETCH/SCALE) |

The wrapper works the same way here: `var(radius/medium)8`.

#### Scalars & enums

Bare literals: `opacity` `0.5` · `rotation` `45` · `blendMode` `MULTIPLY` ·
`visible` `true` · `clipsContent` `false`. Wrappable: `var(token/x)0.5`.

### Structs (YAML)

Serves intents 3, 4, 5, 13, 14, 15, 16 and 19.

Composite types render as YAML maps. Their leaves are atoms. The fields a struct
exposes:

- **node**: `type, name, id, size, position, layoutPositioning, fills[], strokes[], stroke, effects[], radius, opacity, rotation, blend, visible, clipsContent, exportSettings[], layout, cell, sizing, constraints, text, component, componentProperties, variantProperties, overrides, warnings, readError, readErrors, context, children[]`. Children are nested node structs.
- **layout**: `{mode: H|V|NONE|GRID, gap, pad: [t,r,b,l], align: [primary, counter], wrap, rows, cols, rowGap, colGap}`.
  `mode: NONE` disables auto-layout. It is also the opt-out from the creation default. That default gives a frame with no stated `layout` a vertical stack (`tool-surface.md`, *Write model → Create / update*).
  `mode: GRID` enables Figma's CSS-Grid-like layout. The six grid keys (`rows`, `cols`, `rowGap`, `colGap`, `rowSizes`, `colSizes`) are GRID-only. `gap`/`align`/`wrap` are H/V-only.
  `rowSizes`/`colSizes` size the tracks individually (I56). Each holds one **track atom** per row or column, in the CSS-grid vocabulary the concept already has. `1fr` is a fraction of the free space, and bare `fr` means one. `240px` is a fixed track, and bare `240` is the same. `hug` sizes a track to its content.
  Without them a 240px sidebar track and a fractional content track are the same `cols: 2`. The read could not then tell two different grids apart.
  They describe tracks that already exist. A write that names more than the grid has applies the ones that fit, and warns. Raise `rows`/`cols` to the count you mean.
  A read renders a track in exactly the spelling a write takes back (principle 5). A `FLEX` track with no stated fraction renders `1fr` rather than a second spelling of one thing.
  Principle 10: a runtime without the track API receives one capability warning and no assignment.
  `gap` (with `rowGap`/`colGap`) and each `pad` entry are number atoms. A bound one carries its `var()` wrapper (`gap: var(space/8)8`). That matches the uniform `radius` precedent (*Scope*, below).
  A layouted node always renders `gap`, both grid gaps included, and `0` included. The runtime omits `itemSpacing` at 0 and the reader compensates, so a zeroed gap can never read as unset.
  One pair is refused at every write door. `align: ["SPACE_BETWEEN", …]` with a variable-bound `gap` is self-contradictory. Space-between means Figma owns the spacing. The error names the recovery (`bind_variable {clear:true}`, then write). A literal gap beside SPACE_BETWEEN is fine (`tool-surface.md`, *Ordering constraints*).
- **cell**: `{row, col, rowSpan, colSpan, align: [horizontal, vertical]}` (I56). It states which cell of its parent's GRID a node occupies, and how far it reaches. `layout` is what a node does to its children. `cell` is what its parent's grid does to it.
  `row`/`col` are 0-based cell anchors. `rowSpan`/`colSpan` are positive integers. `align` is `MIN`/`CENTER`/`MAX`/`AUTO` per axis, in the same `[horizontal, vertical]` order `layout.align` uses.
  Together they are the classic shell. `{row:0, col:0, colSpan:3}` is a header across every column. `{row:1, col:0, rowSpan:2}` is a sidebar down the rest.
  `cell` is only meaningful on a direct child of a `layout:{mode:'GRID'}` frame. The Figma plugin ignores the write anywhere else, and the warning names the parent's actual mode (principle 10).
  A read states `row`/`col` on every grid child. A grid child's cell is the only thing that says where it is, since its `position` is a pixel x/y the grid computed. So a read that omitted the anchor would let a read-modify-write silently re-auto-place the whole grid (B63's failure, on the field grid exists for).
  A read states spans only past `1`, and `align` only past `AUTO`, because those are the runtime's own defaults.
  A refused cell degrades, it does not throw. Figma's setters refuse an occupied cell, an overlapping span and a span past the last track. The Figma plugin reports each refusal in Figma's own words, and the rest of the write lands. One overlapping span may not cost a whole `create_tree`.
  A write that re-states the anchor a read just returned is a no-op, never a refusal. That node occupies the cell.
  `cell` is not bindable: an index is not a value this face binds a variable through.
- **text**: `{content, font, color, align, valign, decoration, case, paragraphSpacing, runs}`. `font`/`color` are atoms. `runs` carries per-range overrides (see below). Line height and letter spacing are canonical on the `font(...)` atom (`font(...){lh=24, ls=0.5}`). There are no separate top-level `lh`/`ls` text keys.
- **exportSettings**: an array of persistent export presets. Each preset is `{format: PNG|JPG|SVG|PDF, suffix?, constraint?: [SCALE|WIDTH|HEIGHT, value]}`. It round-trips via `get_node`/`update_node`, the persistent-presets path. The `export` tool itself is one-off render/asset output.
- **visible**: a read renders it ONLY when it is `false` (B26, I85). Its ABSENCE means the node is visible, never that the read declined to project it. The same rule holds on each paint and each effect. Effective visibility is the CALLER's walk. A hidden parent does not stamp its children. So a check that has to know whether a node renders must climb the ancestors itself.
- **position**: `[x, y]`. It is parent-relative in a `get_node`/`get_nodes` tree, and ABSOLUTE on a `search` row (I85). A search row is a read ENTERED at that node, so it has no parent box to be relative to. The row says which frame it means with `positionFrame: 'absolute'`. A tree's descendants are relative to their own parent. Mixing the two is what makes an overflow or containment check read backwards.
  A read omits `position` on an invisible child of an auto-layout parent when the read includes the parent. Figma does not lay out hidden children, so the stored value is stale. Principle 10: a value the engine is not maintaining is not presented as live. A read entered AT such a node (drill-by-id) cannot see its parent, and returns the stored value. A hidden `ABSOLUTE` child keeps its position. So does a hidden child of a plain (non-auto-layout) frame. Those coordinates are real.
- **layoutPositioning**: `AUTO` | `ABSOLUTE`, a child's flow vs absolute participation. Paired with the parent's `layout.mode` it is what distinguishes a true absolute child from a flow child. The §7 absolute-positioning audit reads this. `position` alone can't, since flow children still carry x/y.
  `create_tree` applies an ABSOLUTE child's `position` against the parent's FINAL box (B87). `create_tree` defers a parent's FILL/HUG resize until its children are in place (B60). So the position first lands against a provisional box. The resize then re-anchors the child through its own `constraints`. That is correct arithmetic on a box the caller never saw.
  With no re-apply, a bar stated at `[0,10]` inside a frame that hugs from 100 to 40 reads back at `[0,-20]`. That is above the row and outside its parent, with `warnings: []`. `create_tree` therefore re-applies the stated position after the resize, and only to a child that actually drifted. The remedy shape is the same as the post-append x/y re-apply and the `vectorPaths` rebase (B79). Re-state the value after the thing that moved it.
- **componentProperties / variantProperties** (on INSTANCE / variant nodes): the instance's current property values and variant selection. The `componentPropertyDefinitions` are the schema. The component or set holds them, and `get_components` reads them. Read-only: see *Read-only node fields* below.
- **warnings**: the read's honesty channel. It holds one entry per piece of the node's state this read could not represent. Each entry names the field and the reason. An example is a paint type that the grammar does not render. A read omits the field entirely when nothing was lost, so its presence is the signal. Read-only: see below.
- **readError**: the one entry `warnings` cannot carry. It is not a piece of state the read could not represent, but a node the read could not reach. It names the failure on that node alone. The failure is the message the node itself raised. So a read that crosses an unresolvable node returns it labelled, instead of returning nothing at all. The read returns every sibling and ancestor whole. A read omits the field when the node read cleanly, so its presence is the signal. Read-only: see below.
- **readErrors**: the same failure when it has no node to land on. It is a list of `"<id the read saw>: <message>"` entries, reported on the root of the returned tree. A stale handle is named by one id while the read walks, and by another in what the read returns. So the failure cannot always be pinned to a node in the tree the caller receives. The read still reports it, at the root, rather than dropping it. A read omits the field when every failure found its own node. Read-only: see below.
- **Read-only node fields (principle 5 asymmetries).** A read renders six fields of the node struct, and a write ignores them, deliberately:
  - **`componentProperties`**: a projection of the instance's current property values. `set_instance` sets them, and it validates each value against the component's `componentPropertyDefinitions`. A blind spec write-back would have no schema to check against.
  - **`variantProperties`**: likewise a projection of which variant is selected. `set_instance` chooses the variant, or `swap_component` chooses it for a different main.
  - **`id`**: Figma assigns the id when it creates the node. A create cannot choose it, and an update addresses the node by it.
  - **`warnings`**: an observation about the read, not a property of the node. It exists so a lossy read says so, instead of returning an array that looks complete. A read-modify-write that echoes it back changes nothing.
  - **`readError`**: likewise an observation about the read. It names which node refused to be read, and why. There is nothing to write back. A node that carries one is precisely a node whose spec is not trustworthy to write back.
  - **`readErrors`**: the same observation about a node the read could not even locate in what it returned. It describes the read's own blind spot, not this node's state. So writing it back would assert nothing.

  A read-modify-write therefore preserves these values in the document without the
  write asserting them. That is why they can be echoed back safely. Anything else
  the node struct documents does round-trip. A field that stops doing so is a
  bug, not a new entry here.
- **overrides**: the structured override delta on an instance. It states which fields differ from the main component, and which nested instances differ. So the agent can read and report surviving overrides. `get_node` reads the field. It carries field names, not their values. Figma's override record is `{id, overriddenFields}`. So `overrides` says that a field is overridden, never what it was overridden to. Read the value from the node struct itself. The field is report-only, not a write format. `set_instance` accepts per-node `overrides` but degrades them with a warning (`tool-surface.md`), so no read of this field can be fed back to re-apply an override.
- **component** (on INSTANCE): the main-component reference for `create_node(INSTANCE)`. It is `{ key }` for a published/library component or component set. `create_node` calls `importComponentByKeyAsync`, and `importComponentSetByKeyAsync` when that one fails. A set resolves to its `defaultVariant`, which matches the local-`id` path, because you instance a variant and never the set itself. It is `{ id }` for a local component node. The reference also takes optional `properties`, the component-property values, by exact key.
  Write side: both paths. Read side: `get_node` reads back `{ id }` for a local instance, so it round-trips (principle 5). Instance property values read back via `componentProperties`, not here. This field resolves the `tool-surface.md` "create_node(INSTANCE) by key/id" capability to a concrete field.
- **context**: a round-tripping markdown metadata field, with frontmatter scalars + fixed `##` body sections. The field is stored in shared `pluginData` under `CONTEXT_NS = "figmabridge"` / `CONTEXT_KEY = "context"`. It is a plain string, not an atom, and it renders as a YAML block scalar. It is size-capped at 2 KB (`CONTEXT_MAX_BYTES` = 2048).
  View/edit split: the fidelity readers (`get_node`/`get_nodes`) return the full `context`, and it round-trips via `create_node`/`update_node`. The view/list readers (`inspect`/`search`/`get_components`) render a read-only `contextSummary`, the capped frontmatter slice. An over-cap value written via the raw `set_plugin_data` escape hatch is a declared read-only, non-round-trippable state (principle 5). Full field spec: `docs/specs/self-describing-nodes.md`.

### The `{…}` attribute catalogue (completeness)

Serves intent 2.

The single `{…}` channel is how the grammar covers the Figma value space without
inventing a syntax per type. The keys above close the gaps the old grammar
dropped. Those keys are paint `op`/`blend`/`vis`, image `scale`/`rot`/`filter`,
shadow `spread`/`behind`, per-side stroke + `cap`/`join`/arbitrary `dash`,
gradient `tf`, and `video()`/`pattern()` paints. Two struct-level additions:

- **node layout grids**: `grids: ["columns(12,0,24){offset=16, color=#FF000010}", "columns(12,80,20){align=MIN}"]`. This is the grid head + the same `{…}` channel. The full contract is below.
- **vector paths**: `vectorPaths: ["path(NONZERO,\"M0 0 L100 0 L100 100 Z\")", "path(EVENODD,\"M...\")"]`. VECTOR nodes only. Read back from `node.vectorPaths`.
- **text per-range runs**: `runs: [{ at:[0,4], font: font(Inter,Bold,16), color: #FF0000 }]`. Each run is the same atoms scoped by `at:[start,end]`. Base `text.*` is the default, and runs override it.

### columns(count, sectionSize, gutterSize) / rows(...) / grid(sectionSize)

Serves intents 2 and 10.

Layout-grid atoms for a FRAME's `grids[]` field. Figma's own property is `layoutGrids`.

| Variant | Form |
|---|---|
| columns | `columns(count, sectionSize, gutterSize)` |
| rows | `rows(count, sectionSize, gutterSize)` — identical shape, ROWS pattern |
| square grid | `grid(sectionSize)` |

- **`columns`/`rows` positional args:** `count` is a number, or the literal
  `auto`. This is the only place `auto` is legal in this grammar. `sectionSize`
  is the column/row width in px. `gutterSize` is a number, and there is no auto
  gutter.
- **`{…}` keys (`columns`/`rows`):** `align=` (`MIN`/`MAX`/`CENTER`/`STRETCH`,
  default `STRETCH`), `offset=` (leading margin, px), `color=` (hex, the
  grid's display color), `vis=false` (hidden grid).
- `align=STRETCH` (the default) ignores `sectionSize`: under STRETCH,
  Figma derives the section size from the frame. Figma refuses an explicit
  `sectionSize`. Give `sectionSize` a real value only alongside a
  non-STRETCH `align`.
- **`grid(sectionSize)`** is the square-cell pattern: one positional arg, plus
  the shared `color=`/`vis=` keys. The arg is required, and Figma refuses a
  missing `sectionSize`. No `align=`/`offset=`. Those are columns/rows-only.

Examples:
```
columns(12,0,24){offset=16, color=#FF000010}
columns(12,80,20){align=MIN}
grid(8)
```

Read back on the `grids` field of a FRAME node. Write: supply in `create_node`/`update_node` spec as `grids: [columns(...), ...]`. When a grid style owns the field, supply the scalar reference `grids: style(Layout/12col)` instead (**A styled field is a reference, not a list**).

### path(windingRule, "data")

Serves intents 13, 15, 17, 18 and 19.

SVG-path atom for VECTOR nodes. `windingRule` is one of `NONZERO | EVENODD | NONE`. `data` is the SVG path data string. Spaces separate the coordinates. The write parser normalizes a comma to a space.

The command set is normalized on write (B77). Figma's own converter takes `M`, `L`, `C`, `Q` and
`Z`, relative forms included. It refuses `H`, `V` and `A` outright. The error is
*"Failed to convert path. Invalid command at H"*. A value that parses but that Figma refuses lands
the node and drops its geometry. Each refused command is pure syntax sugar over one Figma accepts,
and so are the two shorthand curves `S`/`T`. `H x` is `L x <current y>`. `S`/`T` are `C`/`Q` with
one control point mirrored. An elliptical arc has the standard cubic decomposition (SVG 1.1 F.6.5,
split at 90°). A caller that receives the refusal can do nothing with it except run that same
conversion by hand. So the write face runs it. Data that holds none of the five reaches Figma
byte-for-byte. That is what keeps the read→write round trip below exact. The write face still
forwards an unparseable string unchanged, so an engine refusal remains Figma's to make.

Example: `path(NONZERO,"M0 0 L100 0 L100 100 Z")`

Read back on the `vectorPaths` field of a VECTOR node. Write: supply in `create_node`/`update_node` spec as `vectorPaths: [path(...), ...]`.

**The coordinate frame, and how `position` reads against it (B79).** Path data is written in the
parent's coordinates, and the node's `position` translates that frame rather than replacing
it: `final = stated + <where the data put the ink>`. Figma's own setter is what establishes the
frame. When the setter assigns `vectorPaths`, it rebases the data into the node's box. It resizes
the node to the path bounds. It moves the node to the path minimum. So data written as
`M 60 76 … L 700 185 Z` lands at those numbers, whether or not a position is stated. Consequences,
both ways round:

- **0-based data** (`M 0 0 L 24 24 Z`) offsets by zero, so `position` means exactly what it says.
  This is the common case and it is unaffected.
- **Data in its parent's coordinates** with `position: [0, 0]` lands where the numbers say.
- **A non-zero `position` with non-zero data** shifts the whole shape by that amount. State one or
  the other. A write that states both adds them.

Per-point detail rides in the `{…}` channel, sparsely. Figma holds a vector two ways. The first
is `vectorPaths`, which is `{windingRule, data}`, and this atom's head mirrors it. The second is
`vectorNetwork`, whose vertices additionally carry `cornerRadius`, `strokeCap` and `strokeJoin`.
The path data alone cannot express any of it. A vector drawn by hand or imported from SVG commonly
has it. The detail is two corners rounded to different radii, or an arrowhead on one end of a line
and nothing on the other. Read such a node without this channel, and the agent receives a shape the
file does not have. The shape is sharp where it is round, and blunt where it points.

Three keys carry it. Each key is an **index-keyed sparse list** of `index:value` entries. A list
holds only the points that differ from the node-level default:

| Key | Figma property | Values |
|---|---|---|
| `corners=` | `cornerRadius` | a number, e.g. `corners=[0:12,2:4]` |
| `caps=` | `strokeCap` | `NONE`/`ROUND`/`SQUARE`/`ARROW_LINES`/`ARROW_EQUILATERAL` |
| `joins=` | `strokeJoin` | `MITER`/`BEVEL`/`ROUND` |

Each key has a node-level twin in `stroke()`. That twin holds a value shared by every point.
These keys are for the points that disagree with it. `caps=` is the one that earns its keep. An
arrowhead is a stroke cap, so a line pointing one way needs two different caps, and the node-level
field cannot hold both.

`handleMirroring` is deliberately absent. It decides how Figma's pen tool moves the opposite
handle while a user drags one. It changes nothing rendered, because the `data` string already
carries the handle positions losslessly and those positions fully determine the curve. It is editor
state, not design state. A key that cannot change what anyone sees is not worth a place in the
grammar.

The index is zero-based into the path's points, in the order the `data` string visits them. It uses
the same basis as `text.runs`' `at:[start,end]`. A path with several subpaths (more than one `M`)
keeps one flat sequence. Figma renders all subpaths in a single `data` string, so point 4 of a
two-subpath shape is simply its fifth point overall.
The list is sparse because it scales. A 500-point illustration with three rounded corners renders
three entries, not five hundred (principles 7 and 13). The keys stay inside the atom rather than in a sibling
field. That is what stops the indices drifting away from the points they describe when a path is
rewritten.

A read renders these keys only when a point carries something non-default. So a vector authored
through this grammar has no such keys, and an ordinary read is unchanged.

The absence promise is per key, not blanket. An absent key means that every point is default for
that property. That is what makes reading it worth anything.

One exception, and it is never silent. The index counts points within one path. Figma
numbers a node's vertices across the whole node. The two coincide while `vectorPaths` holds a single
entry, the shape an ordinary vector has, subpaths and all. A node with several entries reads
without the keys, and with a warning naming what the read dropped. A spec written that way is
declined the same way on write. Neither face attaches a radius to whichever corner a flat index
happens to reach. The promise above therefore holds wherever the keys can be trusted. Where the
promise cannot hold, the read says so instead of looking clean.

Nothing in this channel is a silent unknown.

When the points disagree, the node-level twin goes quiet. Figma reports a node's own
`strokeCap` or `strokeJoin` as mixed once its points differ. Mixed is not a value, and a read must
not render it as one. `stroke()` therefore omits that key, and the per-point list carries the whole
truth. That is the reverse of the ordinary case. In the ordinary case the node-level value carries
the truth and the per-point list is absent. Between them exactly one is authoritative, never both
and never neither.

Example. A designer drew this shape with two of four corners rounded, to different radii:

```yaml
vectorPaths: [path(NONE,"M 0 253 L 430.5 0 L 777 494.5 L 218.5 797 Z"){corners=[0:12,2:4]}]
```

A read ignores unknown `{…}` keys, and renders them only when they are non-default (principle 7).

### Worked example (inspect view of one node)

Serves intents 1 and 2.

```yaml
type: FRAME
name: Card
id: "12:34"
size: [320, 180]
fills: [solid(#FFFFFF), linear(135, #3B82F6@0, #1D4ED8@100){op=0.08}]
stroke: stroke(1, {align=INSIDE})
strokes: [#E5E7EB]
effects: style(Elevation/Card)[shadow(0,4,12,#0000001A)]
radius: 12
layout: {mode: V, gap: 8, pad: [16,16,16,16], align: [MIN, MIN]}
children:
  - type: TEXT
    name: Title
    text: {content: "Monthly report", font: style(Heading/H3)font(Inter,SemiBold,18){lh=24}, color: #111827}
  - type: TEXT
    name: Caption
    text: {content: "Updated today", font: font(Inter,Regular,13), color: #6B7280}
```

Structs render as YAML. That form is scannable. Every leaf is one uniform atom.
Variants are only different heads. `var()` and `{…}` apply identically
everywhere. `fills` and `effects` here are the two shapes a styleable field
takes. One shape is a literal array. The other is the style that owns the field,
with the list it resolves to.

### Reading large / deep trees

Serves intent 1, and serves tool-surface.md intent 4.

The trio **depth + budget + a truncation receipt** shapes a tree read (the
tool-surface reading model, decision D1):

- **depth**: at the boundary a node becomes a **stub `{id, name, type, size, childCount}`** that keeps its `id`, so the agent inspects that id again (drill-by-id).
- **budget**: an always-on response-size cap, so even a wide node with very many children can't overflow context. The read returns a capped chunk and `childCount`.
- **truncation receipt**: `truncated: [{id, childCount}]` names exactly which subtrees the read cut. So "continue" is a drill into a named id, not a page scan. The agent reads a wide node's specific children by narrowing with `search`/`match`, never by paginating.

Cursor pagination is for flat list reads only (`search`, `get_styles`,
`get_variables`, …). A cursor is an opaque, self-contained token. A tree read
uses depth/budget/receipt, not a cursor. There is one rule per output shape. See
the tool-surface design.

### var() / style() rules

Serves intents 4, 6, 9 and 12.

- Both wrappers wrap any atom, and the resolved literal always follows. A wrapper
  on an atom with no value is an error on both faces. `fills: [var(surface/2)]` is
  one example. The wrapper names the binding, and the literal is the value. A
  write that carries only a name would leave the appearance undefined until
  something else resolved it. The one form that is not this is a bare
  `style(Name)`. It stands as the whole content of one of the four styleable array
  fields (`fills`, `strokes`, `effects`, `grids`). It stands alone, or as that
  field's only array entry. That form is not a wrapper missing its atom. It is a
  reference to the style that owns the field. The style supplies the value
  (**A styled field is a reference, not a list**). The scalar slots have no
  reference form: on `text.font` and `text.color` a `style()` wraps its resolved
  atom as it always has. A bare one is the valueless-wrapper error above.
- Both wrappers name their source. A read renders `style(Brand/Primary)` and
  `var(radius/medium)`, the design-system name. A read never renders the opaque
  runtime id. The name is what the agent reasons with, and what it would write
  back. An id identifies the binding to Figma, but it tells the agent nothing
  about which token the agent reads. The agent needs a second call to learn which
  token an id names.
- An entry-level wrapper with a value BINDS on write, and the wrappers round-trip
  (principle 5). Entry-level is `var()` on every field it binds, and `style()` on
  the scalar slots `text.font` / `text.color`. A read renders
  `var(surface/2)#141B2E`. When an agent writes that same atom back, the write
  applies the literal and then re-establishes the binding. `var(name)` resolves a
  variable by name and binds the field. `style(Name)` resolves a local style by
  name and category and applies it. The literal applies first. The binding
  applies second. The order decides who wins. The literal guarantees the field is
  never left undefined, and it is what remains if the binding cannot be made. A
  binding that lands governs the value from then on. A token whose value changed
  since the agent last read it overrides the stale literal. That is exactly what
  being bound means.

  A `style()` reference on one of the four styleable array fields has no literal
  half. The style is the whole write. A resolved list rides with the reference,
  and the write does not apply it as literals. No literal remains to survive a
  binding that cannot be made (**A styled field is a reference, not a list**).

  This is what makes the pair symmetric. The read face and the write face speak
  the same string. So a read-modify-write preserves the binding it was shown,
  instead of flattening it to a literal. `bind_variable` and `apply_style` remain
  the explicit route. They bind a field a write is not otherwise touching, and
  they do the things only they do (`bind_variable`'s collection-mode pin).

  It also makes the design-system path the cheap one, and that is what principle 12 needs
  from the grammar. A binding that costs a second call per node per field loses
  to a literal. That literal is inline, and it looks identical on the canvas. So
  the agent writes the right value and skips the token. The document holds no
  binding at exactly the scale where tokens matter most. Inline, the two cost the
  same, and the atom the read returned is already the bound one.

  Binding is by NAME, and the grammar never accepts an id inline. The name is what
  the read rendered, and what the agent reasons with (above). An id inside a
  wrapper is not a shorter spelling of the same thing. It is a second vocabulary,
  and the grammar keeps one. A name resolves to the first match among the file's
  local collections. For a style, it resolves to the first match among the local
  styles of that category. So two collections that publish the same name are
  indistinguishable inline. A colliding name may bind a variable other than the
  one the read reported. That is the standing cost of a name-only grammar, and the
  reason a design system wants distinct token names.

  An unresolvable name degrades, never aborts (principle 10). A `var(name)` with no matching
  variable applies the literal and reports one `warnings[]` entry naming the
  wrapper. A `style(Name)` with no matching style of that category does the same.
  The entry reads `var(surface/2): no variable with that name — literal applied unbound`.
  The write still creates or updates the node with the appearance the agent asked
  for. A missing token costs a binding, never the write.

  That is the rule for a wrapper that sits on a literal. A styleable field written
  as a bare reference has no literal to keep. So there the same failure is an error
  instead of a warning (**A styled field is a reference, not a list**).

  **Scope:** a wrapper binds on the fields listed here. `var()` binds `fills[]`,
  `strokes[]`, a uniform `stroke(…)` weight, a uniform `radius`, and the layout
  spacing scalars. The layout spacing scalars are `layout.gap` (with its GRID
  spellings `rowGap`/`colGap`) and each of the four `layout.pad` sides. `style()`
  binds `fills`, `strokes`, `effects`, `grids` and `text.font`. Both wrappers bind
  `text.color`, which is the text node's first fill. A `var()` binds per paint, so
  `fills[]`/`strokes[]` bind by index. A `var()` on `pad` binds per side, by
  position, because Figma binds every padding side independently, exactly as
  paints bind by index. `pad: [var(space/8)8, 16, var(space/8)8, 16]` binds top
  and bottom, and leaves the sides literal. A `style()` owns the whole field. So
  on the four array fields a `style()` replaces the array. It does not sit inside
  the array (**A styled field is a reference, not a list**).

  A gradient binds per STOP. A gradient's colours are per stop, and so are its
  tokens. A two-colour banner is two design-system decisions. So the stop is the
  one head argument that carries a wrapper of its own:
  `linear(135, var(brand/violet)#7C3AED@0, var(brand/cyan)#22D3EE@100)`. The
  atom-level wrapper cannot say this. One wrapper on `linear(...)` would claim a
  single variable owns both ends. Only `var()` applies. A style names a whole
  paint slot, and there is nothing for it to own one stop of. An unbound stop
  stays bare beside a bound neighbour. Figma carries the binding on the ColorStop
  (`gradientStops[i].boundVariables.color`). Where a runtime does not carry it,
  the literal colour lands, and one `warnings[]` entry names the stop it could not
  bind (principle 10).

  Everywhere else a wrapper still resolves to its literal and reports one
  `warnings[]` entry. So a write is never silent about the half it could not do.
  Three of those are exceptions a read can itself render, and this section names
  all three deliberately. Each one is a value the grammar splits finer than the
  binding surface does. The first is a per-range **`text.runs[].color`**, which the
  binding surface reaches only at node level. The second is a **per-corner `radius`**
  (`var(radius/md)[8,8,0,0]`), because Figma binds all four corners with one field.
  Binding it would square the corners the tuple says are different, so the write
  keeps the geometry and drops the binding. The third is a **per-side stroke weight**
  (`var(border/thin)stroke([0,0,1,0])`), for the same reason on the other axis. One
  binding cannot express four sides, so the write lands the four weights and drops
  the binding.
- Wrappers reach descendants, and a read resolves per token, not per field. A read
  renders `style(...)`/`var(...)` on every node it returns complete. Those nodes
  are the requested node and, within `depth`, its descendants. Anything else would
  contradict the edit reader's own promise of *"the node's complete faithful spec at the requested depth"* (tool-surface → *Read model*).
  A descendant whose `style(Brand/Primary)` had been flattened to `#0A84FF` looks
  writable and is not. That is precisely the failure principle 5 exists to prevent.

  The bound is per distinct token, not per bound field. A 12-card design-system
  subtree holds 97 nodes and 280 bound fields. Its bindings resolve from 8
  distinct ids, because a design system is a few tokens reused everywhere. Principle 12
  makes that the house style, so the denser the document the better the ratio.
  Resolving each distinct id once costs 1 ms. Even resolving per field costs
  26 ms.

  The cost therefore scales with how many tokens the document defines, not with
  how large the subtree is. That is a bound that tightens as a tree grows. Resolve
  each distinct id once per read. Apply it by id.

  `component.key` follows, on its own measurement. A read cannot resolve an
  instance's main by id, and it must ask each instance. So batching does not
  apply, and the only question is whether the per-instance call is affordable. It
  is affordable: 48 instances resolve in 2-5 ms (~0.06 ms each), the same order as
  the bindings above. One rule covers both.

### A styled field is a reference, not a list

Serves intents 3, 10 and 11.

Figma holds one style link per field slot, and a node has five slots: fill,
stroke, effect, text and grid (the five `apply_style` names). Each slot has one
owner, exclusively. A style owns the whole field, or the field is literal. No
state holds a style and an extra literal side by side. There is no way to ask
Figma for one. A write that assigns the field directly on a styled node detaches
the style. That is Figma's own behaviour, not this bridge's. The slots are
independent of each other. So a node that carries a paint style on `fills` and an
effect style on `effects` at the same time is ordinary, and both round-trip. Two
field names can reach one slot, though. A TEXT node's `text.color` is its first
fill, so `fills` and `text.color` are two spellings of that node's fill slot, not
two slots.

An array-valued styleable field is `fills`, `strokes`, `effects` or `grids`. Such
a field has exactly two write forms:

- **a reference**. The field is the scalar atom `style(Name)`, and the style
  supplies every entry: `effects: style(AB/Blur)`
- **a list of literals**. The field is an array, each entry its own atom,
  `var()` wrappers included: `effects: [bg-blur(24), shadow(0,8,24,#00000066)]`

A reference may carry the resolved list a read appends to it.
`effects: style(AB/Blur)[bg-blur(24)]` is such a write. That write means exactly
what the bare reference means. The style is the field's content, so the list
rides with it and the write never applies it as literals. That is what makes a
read writable verbatim.

The write names a ride-along list that differs from the style. It does not obey
that list, and it does not drop it in silence (principle 10). The style governs, so the
write lands the style's own content either way. When the list written is not what
the style supplies, the write reports one `warnings[]` entry. The entry names the
style, what the style actually supplies, and what did not land:

```
style(AB/Blur) owns effects — it supplies [bg-blur(24)], so the 1 extra effect written beside it was not applied; add it to the style, or write every effect as a literal.
```

A verbatim write-back never fires it. The list a read just rendered is the
style's content, so the two are equal and the round-trip stays silent. It fires
on a list an agent composed itself. That list is the "team blur plus my shadow"
the refusals catch in array spelling. It also fires on a list that went stale
because the style changed after the read, which is worth hearing too. The write
compares canonical atom strings, order included, against the style that rules 3
and 4 already resolved. A list that differs without carrying extras earns the
same single warning. Such a list is reordered, or shorter than what the style
supplies. The warning is phrased for what it is. It names the style's content,
and it names the written list as not what landed. It is a warning, never a
refusal. A style edited between the read and the write must not turn a correct
write-back into an error. The warning reads the ride-along in every spelling the
write face accepts. Those spellings are the bracketed list, the legacy lone atom
beside the style, the array-wrapped read form, and the same-name multi-entry
array. The warning reads them exactly as rules 3 and 4 read the reference, so no
spelling is the quiet one.

**Write sugar:** the write face accepts a one-entry array whose only entry is a
style, as the reference form. The spellings are
`effects: [style(AB/Blur)bg-blur(24)]`, the bare `effects: [style(AB/Blur)]`, and
the read form array-wrapped out of habit,
`effects: [style(AB/Blur)[bg-blur(24)]]`. The write face accepts them the way it
accepts `image(url)` for `image(HASH)`, so a spec written against the older
grammar stays writable. The sugar reaches the legacy read form too. That form is
an array whose entries are all wrapped by the same style name, the shape the
older reader rendered for a multi-value style. It normalises to the reference
exactly as the lone atom does. Its entries ride as the resolved list through the
differ warning, like any other spelling. Like `image(url)` it is write-only, and
a read renders the reference.

The server refuses four inputs, and raises `INVALID_PARAM` before the write
reaches the document. The four are:

1. a `style()` entry beside literal siblings in one field.
2. two or more different `style()` names in one field (same-name entries are
   the multi-entry sugar above). This covers the cross-field spelling of that
   mistake too. That spelling is a different style named on `fills` and on
   `text.color` of one TEXT node, which are one slot.
3. a reference whose name resolves to a style of the wrong type for the slot.
   A paint style named on `effects` is one. An effect style named on `fills` is
   another.
4. a reference whose name resolves to nothing.

Rules 3 and 4 read the reference in every spelling. The scalar and the array
sugars are the same input, so no spelling is the loophole.

Rules 1 and 2 are the mix the slot cannot hold. The write states more than one
owner for a field that has room for one. So landing it would mean choosing which
half of the request to drop. Dropping half a request is the failure this form
exists to make unrepresentable. Rules 3 and 4 are where a reference departs from
the degrade rule above. A wrapper that sits on a literal still has that literal
when its name resolves to nothing, so it warns and the appearance survives. A
reference has no literal, because the name is the field's whole content. So
degrading would write nothing at all and call it success.

Every refusal says how to write what was meant, not only what was wrong. Rules
1 and 2 carry this message, naming the field the write used:

```
a style owns the whole effects list — use a style containing every effect you want, or write them all as literals (a style cannot be combined with literal siblings)
```

So the same message reads `fills`, `strokes` or `grids` on those fields. Rules 3
and 4 name the style that failed to resolve and what the slot needed instead, in
the same teach-the-fix shape.

A read renders the reference with its resolved list. The atom for a styled array
slot is the wrapper, then a **bracketed comma-separated list** of the atoms the
style resolves to. Each atom in that list is the ordinary canonical atom of that
field's family, `{…}` and all:

```
fills: style(Glass/Fill)[#141B2E99]
effects: style(AB/Blur)[bg-blur(24), shadow(0,8,24,#00000066)]
```

The brackets are always there. A read renders a one-entry list for a style that
holds one effect. So the parser parses the form unconditionally, and never sniffs
it. No entry inside the list carries a wrapper of its own. The read names the
style once, outside, and that style is the source of all of them.

Everything a read renders is writable verbatim, and writing it back changes
nothing (principle 5). The name resolves to the same style, the style still owns the
field, and re-applying it re-establishes the same link. The resolved list is what
the read showed for it, not a second instruction competing with it. A
read-modify-write of a styled node is a no-op on both the appearance and the
binding.

What this does not change.

- **`text.font`** is the text slot, and a text style resolves to a single font
  atom. So it keeps the scalar shape it has always had:
  `style(Heading/H1)font(Inter,Bold,32)`, no brackets, because there is no list
  to bracket. There is no reference form on a scalar slot. The resolved atom is
  required there exactly as it is today. The array slots' list-after-wrapper form
  is that precedent widened to fields that hold many atoms, not a second grammar.
  `text.color` is the same scalar shape, and it is the text node's first fill.
- **`var()`** is untouched, on every field it already reaches. A variable binds
  one paint, so a `var()` wraps an entry, and several entries may each carry
  their own: `fills: [var(surface/2)#141B2E, #FFFFFF20]`. That is the difference
  between the two wrappers in one line. A `style()` names the owner of a field,
  and a `var()` names the source of an entry. That is why only one of them turns
  a field into a scalar.
- The atom is the same string on both faces (principle 11). `style(AB/Blur)[bg-blur(24)]`
  is byte-identical in the YAML view and in the JSON edit form. Only the quoting
  around it belongs to the face.

### Notes

Serves intents 3 and 4.

- The `NodeSpec` in `packages/shared` is the schema source of truth for the
  round-tripping edit form. This doc governs the value grammar used inside it and
  in the inspect view.
- Hex is always uppercase, 6 or 8 chars, no shorthand.

## Acceptance criteria

Run each command from the repository root. Each command passes when it exits 0.

- [ ] `(cd packages/server && bun test test/grammar/tokenize.test.ts test/grammar/round-trip.test.ts test/grammar/node-roundtrip.test.ts)` (intents 2, 3 and 5).
- [ ] `(cd packages/server && bun test test/grammar/write-sugar.test.ts test/serialize/field-symmetry.test.ts)` (intents 3 and 4).
- [ ] `(cd packages/server && bun test test/serialize/wrapper-names.test.ts test/serialize/wrapper-no-raw-id.test.ts)` (intents 4 and 12).
- [ ] `(cd packages/server && bun test test/serialize/wrapper-bind-write.test.ts)` (intents 6 and 9).
- [ ] `(cd packages/figma-plugin && bun test src/bind-wrappers.test.ts)` (intents 6 and 9).
- [ ] `(cd packages/server && bun test test/serialize/styled-fields.test.ts test/serialize/style-refs.test.ts test/serialize/styled-round-trip.test.ts test/integration/e2e-styled-fields.test.ts)` (intents 3, 10 and 11).
- [ ] `(cd packages/figma-plugin && bun test src/construction-defaults.test.ts)` (intents 7 and 8).
- [ ] `(cd packages/server && bun test test/grammar/grid.test.ts test/serialize/grid-track.test.ts test/serialize/node-spec-reader.test.ts)` (intents 3, 13 and 16).
- [ ] `(cd packages/figma-plugin && bun test src/grid-cell.test.ts)` (intents 6 and 16).
- [ ] `(cd packages/figma-plugin && bun test src/vector-points.test.ts)` (intents 15 and 17).
- [ ] `(cd packages/server && bun test test/grammar/path.test.ts test/grammar/svg-path.test.ts)` (intent 18).
- [ ] `(cd packages/figma-plugin && bun test src/vector-origin.test.ts src/absolute-position.test.ts)` (intent 19).
