// node-spec-schema.ts — Zod mirrors of node-spec.ts.
//
// The inferred types MUST match node-spec.ts exactly (asserted at
// compile time in test/node-spec-schema.test.ts via the Equal<> guard —
// `bun run typecheck` is the gate). Every leaf is a string atom; the
// grammar of those strings is validated by the server-side parser, not
// here (the schema validates SHAPE, the parser validates VALUE).

import { z } from 'zod'
import type {
  NodeSpec,
  NodeSpecOrStub,
  TreeNodeSpec,
} from './node-spec'

// An atom is any string in the expression grammar (validated downstream).
const atomSchema = z.string()

// A styleable ARRAY field: the scalar `style(Name)[…]` reference OR an array of
// literal atoms — one slot, one owner (node-spec.ts's StyledAtoms). WHICH of
// the two a value is is decided by the server-side parser, which also raises
// the mixes the slot cannot hold; the schema validates only the shape.
const styledAtomsSchema = z.union([
  atomSchema,
  z.array(atomSchema),
])

// A number leaf a var() wrapper may bind: the bare number, or the number
// carrying its wrapper ("var(space/8)8"). The SHAPE is validated here; whether
// the wrapped string parses is the server-side grammar's job.
const numberAtomSchema = z.union([z.number(), atomSchema])

export const layoutSpecSchema = z.object({
  mode: z.enum(['H', 'V', 'NONE', 'GRID']),
  gap: numberAtomSchema.optional(),
  pad: z
    .tuple([
      numberAtomSchema,
      numberAtomSchema,
      numberAtomSchema,
      numberAtomSchema,
    ])
    .optional(),
  align: z.tuple([z.string(), z.string()]).optional(),
  wrap: z.boolean().optional(),
  // GRID-mode keys (M12): two independent gaps, separate row/col counts.
  rows: z.number().int().positive().optional(),
  cols: z.number().int().positive().optional(),
  // Non-negative on the NUMBER branch, as before; the wrapped spelling is a
  // string, whose value the server-side grammar validates.
  rowGap: z
    .union([z.number().nonnegative(), atomSchema])
    .optional(),
  colGap: z
    .union([z.number().nonnegative(), atomSchema])
    .optional(),
  // Per-track sizing (I56): one track atom per row/column — `1fr`, `240px`,
  // `hug`. The SHAPE is validated here; the spelling of each atom is the
  // server-side grammar's (serialize/grid-track.ts).
  rowSizes: z.array(atomSchema).optional(),
  colSizes: z.array(atomSchema).optional(),
})

/**
 * A grid child's cell (I56) — where it sits in the parent's GRID and how far it
 * reaches. Plain numbers, no atom grammar: an index is not a value a variable
 * binds through this face.
 *
 * A span is a POSITIVE integer, and an anchor a NON-NEGATIVE one, because that
 * is what Figma's setters accept — `gridColumnSpan = 0` throws. Stating the
 * bound here turns a caller's typo into a clean param rejection instead of a
 * plugin-side degrade the caller has to read the warnings to find.
 */
export const gridCellSchema = z.object({
  row: z.number().int().nonnegative().optional(),
  col: z.number().int().nonnegative().optional(),
  rowSpan: z.number().int().positive().optional(),
  colSpan: z.number().int().positive().optional(),
  align: z.tuple([z.string(), z.string()]).optional(),
})

export const textRunSchema = z.object({
  at: z.tuple([z.number(), z.number()]),
  font: atomSchema.optional(),
  color: atomSchema.optional(),
})

// lh/ls are canonical on the font(...) atom — no top-level lh/ls keys
// (review finding #3).
export const textSpecSchema = z.object({
  content: z.string(),
  font: atomSchema,
  color: atomSchema.optional(),
  align: z.string().optional(),
  valign: z.string().optional(),
  decoration: z.string().optional(),
  case: z.string().optional(),
  paragraphSpacing: z.number().optional(),
  runs: z.array(textRunSchema).optional(),
})

export const exportSettingSchema = z.object({
  format: z.enum(['PNG', 'JPG', 'SVG', 'PDF']),
  suffix: z.string().optional(),
  constraint: z
    .tuple([
      z.enum(['SCALE', 'WIDTH', 'HEIGHT']),
      z.number(),
    ])
    .optional(),
})

export const overrideEntrySchema = z.object({
  path: z.string(),
  field: z.string(),
  // Optional because Figma's override record carries field NAMES only — the
  // reader has no value to report. Required here would reject the read-back of
  // any instance carrying overrides at the MCP boundary.
  value: z.string().optional(),
})

export const idStubSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  // Optional: a PAGE has no size, so a stub for one carries none (B26/B51).
  size: z.tuple([z.number(), z.number()]).optional(),
  childCount: z.number(),
})

// The NodeSpec field set, sans `children` (added per-variant below so
// the read shape (NodeSpecOrStub[]) and the write shape (TreeNodeSpec[])
// can diverge while sharing one field block).
const nodeSpecBase = {
  // identity
  type: z.string(),
  name: z.string().optional(),
  id: z.string().optional(),

  // geometry
  size: z.tuple([z.number(), z.number()]).optional(),
  position: z.tuple([z.number(), z.number()]).optional(),
  layoutPositioning: z
    .enum(['AUTO', 'ABSOLUTE'])
    .optional(),

  // layout
  layout: layoutSpecSchema.optional(),
  cell: gridCellSchema.optional(),
  sizing: z.tuple([z.string(), z.string()]).optional(),
  constraints: z.tuple([z.string(), z.string()]).optional(),
  minWidth: z.number().nullable().optional(),
  maxWidth: z.number().nullable().optional(),
  minHeight: z.number().nullable().optional(),
  maxHeight: z.number().nullable().optional(),

  // visual — all atoms
  fills: styledAtomsSchema.optional(),
  strokes: styledAtomsSchema.optional(),
  stroke: atomSchema.optional(),
  effects: styledAtomsSchema.optional(),
  radius: atomSchema.optional(),
  opacity: z.number().optional(),
  rotation: z.number().optional(),
  blend: z.string().optional(),
  visible: z.boolean().optional(),
  clipsContent: z.boolean().optional(),
  grids: styledAtomsSchema.optional(),
  vectorPaths: z.array(atomSchema).optional(),

  // node-type-specific shape fields (plain pass-through — no atom grammar)
  /** Number of points/sides — POLYGON and STAR nodes. */
  pointCount: z.number().int().min(3).optional(),
  /** Inner radius ratio 0..1 — STAR nodes only. */
  innerRadius: z.number().min(0).max(1).optional(),
  /** Collapse section contents — SECTION nodes only. */
  sectionContentsHidden: z.boolean().optional(),
  /** True when this node clips siblings below it in the same parent (mask). */
  isMask: z.boolean().optional(),
  /** Mask mode — only meaningful when isMask is true. */
  maskType: z
    .enum(['ALPHA', 'VECTOR', 'LUMINANCE'])
    .optional(),

  /**
   * M13 — Per-collection explicit variable mode pins (READ-ONLY map).
   * Maps collectionId → modeId. Write via bind_variable's `mode` param.
   * Omitted when absent/empty. NOT emitted by specToFigma (principle 11 — write is
   * one-collection-per-call via bind_variable, not a node-spec field).
   */
  explicitVariableModes: z.record(z.string()).optional(),

  /**
   * Read-only projection. Maps component property name → the field on this
   * node that the property controls. Write via update_component's
   * targetNodeId/field binding.
   */
  componentPropertyReferences: z
    .record(z.string())
    .optional(),

  // text
  text: textSpecSchema.optional(),

  // export presets
  exportSettings: z.array(exportSettingSchema).optional(),

  // component / instance
  component: z
    .object({
      key: z.string().optional(),
      id: z.string().optional(),
      properties: z
        .record(z.union([z.string(), z.boolean()]))
        .optional(),
      // M14: read-emitted hint; true when the main component is from a
      // published library. Write path prefers key when remote===true.
      remote: z.boolean().optional(),
    })
    .optional(),
  componentProperties: z
    .record(z.union([z.string(), z.boolean()]))
    .optional(),
  variantProperties: z.record(z.string()).optional(),
  overrides: z.array(overrideEntrySchema).optional(),
  context: z.string().optional(),
} as const

// NodeSpec — read/edit shape. `children` is NodeSpecOrStub[] (a child is
// a full spec or a depth/wide-collapse stub). Recursive via z.lazy; the
// child union is inlined so the two recursive schemas have no
// forward-reference cycle (defined before nodeSpecOrStubSchema below).
export const nodeSpecSchema: z.ZodType<NodeSpec> = z.lazy(
  () =>
    z.object({
      ...nodeSpecBase,
      children: z
        .array(
          z.lazy(() =>
            z.union([nodeSpecSchema, idStubSchema]),
          ) as z.ZodType<NodeSpecOrStub>,
        )
        .optional(),
    }),
)

// NodeSpecOrStub — a child node is a full spec or a depth/wide stub.
export const nodeSpecOrStubSchema: z.ZodType<NodeSpecOrStub> =
  z.lazy(() => z.union([nodeSpecSchema, idStubSchema]))

/**
 * `create_node`'s spec: every NodeSpec field EXCEPT `children` (I67).
 *
 * `create_node` builds ONE node and has since M2. Its param schema nonetheless
 * advertised a fully recursive `children` array, which the handler then
 * stripped with a post-hoc warning — twelve recordings of agents building a
 * tree, reading a success, and finding one node. A schema is the first thing
 * an agent reads, so an advertised-and-ignored field is the most expensive
 * documentation there is.
 *
 * Subtraction on the ADVERTISED shape only. It stays PASSTHROUGH so a caller
 * who sends `children` anyway still reaches the handler and is still told —
 * dropping the key at the schema boundary would trade a misleading invitation
 * for a silent drop, which is the same failure pointed the other way.
 *
 * `nodeSpecSchema` keeps its recursive `children`: it is the READ shape, and
 * `NodeSpec` is what every reader emits.
 */
export const createNodeSpecSchema = z
  .object({ ...nodeSpecBase })
  .passthrough()

// partialNodeSpecSchema — every field optional (for update_node, where a
// supplied field is replaced wholesale and an omitted field is left
// untouched). `type` is optional here (a patch need not restate it), and so is
// every member of the `text` STRUCT: `{text:{content}}` rewrites the copy and
// leaves the type alone. `font` stays REQUIRED on nodeSpecSchema — a TEXT node
// cannot be created without one — but requiring it to change a string would
// make the partial-patch contract false for exactly one struct.
//
// PASSTHROUGH, deliberately: zod's default STRIPS an unknown key, which turned
// `update_node({patch:{x:10}})` into a success that changed nothing and warned
// about nothing. Keeping the key lets the handler SEE it and say so (principle 10). It is
// still never written — the converter emits only fields it knows.
export const partialNodeSpecSchema = z
  .object({
    ...nodeSpecBase,
    type: z.string().optional(),
    text: textSpecSchema.partial().optional(),
    children: z.array(nodeSpecOrStubSchema).optional(),
  })
  .passthrough()

/**
 * The keys `update_node`'s patch face knows, read off the schema itself so the
 * two cannot drift. Anything else in a patch is reported, never applied.
 */
export const NODE_SPEC_PATCH_KEYS: ReadonlySet<string> =
  new Set(Object.keys(partialNodeSpecSchema.shape))

/**
 * `update_node`'s patch: the partial NodeSpec minus `children` (I67).
 *
 * `update_node` has never moved a node's children — structure moves through
 * `create_node`/`create_tree` and `reparent_node` — yet `children` sat in the
 * advertised patch shape and was dropped in silence, which is worse than
 * `create_node`'s post-hoc warning was.
 *
 * `partialNodeSpecSchema` itself is left intact on purpose. It is the source
 * `NODE_SPEC_PATCH_KEYS` and `search`'s `SEARCH_FIELDS` are both derived from,
 * and `search fields:['children']` is a legitimate projection over a hydrated
 * row. `.omit()` preserves the passthrough setting, so a straggler still
 * arrives and is still named (`childrenIgnoredWarnings`).
 */
export const updateNodePatchSchema =
  partialNodeSpecSchema.omit({ children: true })

// slotSpecSchema — one `update_component` slot entry in its object form (B30):
// the slot's NAME plus the spec applied to the freshly created slot. A fresh
// slot is born 100×100 FIXED and opaque #FFFFFF (its layout is the creation
// default's — B29), so `fills`/`sizing`/`size` are the fields that make it
// usable and `layout` is stated only to override the default — but the
// spec is applied by the SAME write face `update_node`'s patch goes through, so
// this IS that patch with `name` required. Restating a subset here would be a
// second, drifting definition of one shape: a field typed here and not there
// (or vice versa) is exactly how `{strokes: 5}` used to reach the converter and
// die as an opaque server-side TypeError instead of a clean param rejection.
// Passthrough is inherited: an unknown key survives so the handler can REPORT
// it (principle 10) rather than have zod strip it silently.
export const slotSpecSchema = partialNodeSpecSchema.extend({
  name: z.string(),
  /**
   * Where inside the component the slot goes (I60).
   *
   * `createSlot()` takes no argument and drops the slot at the component's
   * root. A real component puts its slot inside something — a card's body, a
   * row's trailing cell — so every nested slot cost a second `reparent_node`
   * call, and until it landed the component was laid out wrong.
   *
   * The target must be a node inside this same component that can have
   * children. Anything else leaves the slot at the root and says why: a slot
   * silently parked somewhere the caller did not ask for is worse than one
   * still at the root, because only the second is where the caller can find it.
   */
  parentId: z.string().optional(),
})

/** A slot entry: a bare name (back-compat) or a name plus its spec. */
export const slotEntrySchema = z.union([
  z.string(),
  slotSpecSchema,
])

// treeNodeSpecSchema — create_tree shape: a NodeSpec with recursive
// TreeNodeSpec children, a { ref } pool reference, or an { id } clone.
//
// The `{ ref }` branch carries the fields written BESIDE it (B83). It used to
// be a bare `z.object({ref})`, which zod strips to `{ref}` alone — so twelve
// icons sent as `{ref:'ink', vectorPaths:['path(NONE,"M 3 3 …")']}` came back
// as thirteen ids and `warnings: []`, a clean success, with every vector at
// [100,100] and `vectorPaths: []`. The paths were valid: the identical string
// through `update_node` landed on the same node. They never reached the write
// face at all. PASSTHROUGH for the same reason `partialNodeSpecSchema` is: a
// key the handler cannot see is a key the handler cannot report.
export const treeNodeSpecSchema: z.ZodType<TreeNodeSpec> =
  z.lazy(() =>
    z.union([
      z.object({
        ...nodeSpecBase,
        children: z.array(treeNodeSpecSchema).optional(),
      }),
      z
        .object({
          ...nodeSpecBase,
          type: z.string().optional(),
          text: textSpecSchema.partial().optional(),
          ref: z.string(),
          children: z.array(treeNodeSpecSchema).optional(),
        })
        .passthrough(),
      z.object({ id: z.string() }).passthrough(),
    ]),
  )
