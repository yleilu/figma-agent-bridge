// tool-params.ts — per-tool Zod param schemas for the MCP tool surface.
//
// SSOT mixin pattern: the full tree-read tool (`inspect`) spreads
// `treeReadParamsSchema.shape` (depth/budget/fields/profile/match); the
// fidelity-first readers (`get_node`/`get_nodes`) spread the REDUCED
// `fidelityReadParamsSchema.shape` (depth/fields/profile — no budget, no
// match, per D1/principle 5); and list-read tools spread `listReadParamsSchema.shape`
// (cursor/limit/fields/match). This ensures that schema changes to a mixin
// propagate automatically.
//
// SUBPATH (not barrel-exported): this module is the canonical per-tool param
// surface for the live server, imported via the
// `@figma-agent-bridge/shared/tool-params` subpath. It is deliberately kept off
// the barrel `export *` to avoid re-introducing a name clash with schemas.ts /
// create-schemas.ts, both of which still export ONE barrel-exported schema each
// (connectParamsSchema and createFromSvgParamsSchema). The former green-window
// twins in those modules (the M2 read params + create_node/create_tree/
// create_component) were retired in M3-E; their canonical shapes live here.
//
// `connectParamsSchema` stays in schemas.ts (it has its own test + is barrel
// exported); status/connect for the session is covered by statusParamsSchema
// here + connectParamsSchema there.

import { z } from 'zod'
import { FEEDBACK_CATEGORIES } from './feedback'
// M22b — every tool params schema below is built with `strictParams`, never a
// bare `z.object`: an undeclared top-level key is REJECTED, not stripped. The
// mixins (`fileTargetParamsSchema`, the two read/pagination mixins) stay plain
// objects, because only their `.shape` is ever spread.
import { strictParams } from './strict-params'
import { identityHeadersSchema } from './identity-headers'
import {
  createNodeSpecSchema,
  partialNodeSpecSchema,
  slotEntrySchema,
  treeNodeSpecSchema,
  updateNodePatchSchema,
} from './node-spec-schema'
import {
  treeReadParamsSchema,
  fidelityReadParamsSchema,
  listReadParamsSchema,
  cursorSchema,
  profileSchema,
} from './read-model'

// ---------------------------------------------------------------------------
// Pagination mixin — the limit+cursor pair (principle 13)
//
// The cheap doc-bounded list reads (get_styles / get_variables / list_fonts /
// get_reactions / get_annotations / list_pages) keep their OWN params but share
// the SERVER-SIDE pagination contract: a default `limit` (100) caps the page
// and an opaque `cursor` continues it (the server slices the plugin's full list
// via `paginateList`). They take JUST these two fields — NOT the full
// `listReadParamsSchema` (which also carries `fields`/`match`), since these
// reads do not project or run the matcher; `search` keeps that fuller mixin.
// ---------------------------------------------------------------------------

/** The limit+cursor pagination pair shared by every bounded list read (principle 13). */
export const listPaginationParamsSchema = z.object({
  cursor: cursorSchema
    .optional()
    .describe(
      'Opaque continuation token from a prior page (returned only when truncated). Pass it back verbatim to fetch the next page.',
    ),
  limit: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'Max results per page (default 100). Results beyond this are truncated; use the returned cursor to continue.',
    ),
})

// ---------------------------------------------------------------------------
// File-target mixin — the per-call `fileKey` every tool takes (principle 3), plus the
// reserved, server-managed `sessionId` header (request-envelope.md).
//
// Addressing is per-call, not server-stamped from the connection. The non-file
// tools are the exceptions and keep their own schemas: `connect` (discovery),
// `status` (no per-call file), and `record_feedback` (global feedback store, no
// file) — the three registered via registerSessionTool.
// overview.md + request-envelope.md are the source of truth.
// ---------------------------------------------------------------------------

/** The per-call fileKey (required) + the reserved identity headers, shared by every file-addressed tool. */
export const fileTargetParamsSchema = z.object({
  fileKey: z
    .string()
    .min(1)
    .describe(
      'Stable Figma fileKey of the file this call operates on (from status/connect available[]). Required — the server never guesses which file (principle 3).',
    ),
  ...identityHeadersSchema.shape,
})

// ---------------------------------------------------------------------------
// Read tools — fidelity-first tree readers (depth / fields / profile ONLY)
//
// `get_node` / `get_nodes` are the D1/principle 5 fidelity exception: they spread the
// REDUCED `fidelityReadParamsSchema` (depth + projection), NOT the full
// `treeReadParamsSchema`. They are NEVER budget-truncated (a budget-capped edit
// read would break the round-trip) and carry NO `match` filter (the edit reader
// returns the node's faithful spec, it does not filter at the source). `inspect`
// (below) keeps the full mixin — it legitimately takes budget + depth + match.
// ---------------------------------------------------------------------------

/** Params for `get_node`: retrieve a single node by ID. */
export const getNodeParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z.string().describe('The node ID to retrieve.'),
  ...fidelityReadParamsSchema.shape,
})

/** Params for `get_nodes`: retrieve multiple nodes by their IDs. */
export const getNodesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeIds: z
    .array(z.string())
    .describe('Array of node IDs to retrieve.'),
  ...fidelityReadParamsSchema.shape,
})

/**
 * Params for `inspect`: deep-inspect a node or page.
 * Omitting both `nodeId` and `pageId` inspects the current selection: a
 * multi-node selection returns a FOREST under a synthetic
 * { type: 'SELECTION', children: [<node>, …] } root, with depth/budget and the
 * truncation receipt applied across the whole set; a single selected node
 * returns that node's view; an empty selection falls back to the current page.
 */
export const inspectParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .optional()
    .describe(
      'Node ID to inspect. Omit to inspect the current selection (a multi-node selection returns a SELECTION forest of all selected nodes).',
    ),
  pageId: z
    .string()
    .optional()
    .describe(
      'Page ID to inspect. Omit to use the current page.',
    ),
  ...treeReadParamsSchema.shape,
})

// ---------------------------------------------------------------------------
// Read tools — list read mixin (cursor / limit / fields / match)
// ---------------------------------------------------------------------------

/**
 * Search scope: where the scan runs.
 *   document  — every page (default)
 *   page      — a single page (requires `pageId`)
 *   node      — a node subtree (requires `nodeId`)
 *   selection — the current selection's subtrees
 */
export const searchScopeSchema = z.enum([
  'document',
  'page',
  'node',
  'selection',
])

/**
 * What an unknown TOP-LEVEL key on `search` is told (Decision C2, B52).
 *
 * Zod strips an unknown key by default, and on `search` that strip INVERTS the
 * reply: the filter the caller stated disappears and the call becomes a
 * match-all, which is itself a valid search — so nothing downstream can notice.
 * `search({scope:'node', nodeId, name:'Label'})` returned the whole scope, 17
 * rows, zero warnings. The key is therefore REJECTED, not dropped (principle 10).
 *
 * The message points at `match`, because mis-nesting a filter is what produces
 * the unknown key. It does not name the key itself: zod's `unrecognized_keys`
 * issue already carries a `keys` array, and the ZodError the MCP layer renders
 * is the issue list verbatim — so the reply names the key AND says where it
 * belongs.
 */
const SEARCH_UNKNOWN_KEY =
  'search takes its filters inside `match`, never at the top level. ' +
  'Move the key(s) this issue names into `match` — e.g. match:{name:"Label"}. ' +
  'The top-level keys are: fileKey, scope, pageId, nodeId, depth, match, ' +
  'fields, profile, limit, cursor.'

/**
 * NodeSpec keys a SEARCH ROW cannot carry, whatever the schema shape says.
 *
 * `context` is the only one (B64). It is a genuine, round-trippable NodeSpec
 * field on the WRITE face, so `partialNodeSpecSchema` is right to hold it —
 * and every bounded reader deletes it after projection and attaches the capped
 * `contextSummary` instead (self-describing-nodes.md). `fields:['context']`
 * was therefore accepted, paid for a document walk and a 50-node hydration,
 * and returned one empty object per result.
 */
const SEARCH_UNPROJECTABLE: ReadonlySet<string> = new Set([
  'context',
])

/**
 * Every name `search`'s `fields` allow-list accepts (I58).
 *
 * Read off the NodeSpec schema itself, plus the two projections that exist only
 * on a search row. Enumerating it by hand is what went wrong with the `full`
 * profile, which fell eight fields behind NodeSpec while claiming to be all of
 * it — a list that must name every key is a list that will drift.
 *
 * `characters` is a TEXT node's copy, which no NodeSpec field holds.
 * `childCount` is how many children a result has, and it is the only way to
 * rebuild a tree from the flat DFS list `search` returns — without it a
 * document sweep tells you what exists and nothing about what contains what.
 *
 * An entry outside this set is REFUSED rather than dropped. A dropped field is
 * indistinguishable from a field the node does not carry, so `fields:['id',
 * 'childCount']` came back as bare ids and read exactly like a document where
 * nothing has children (M22: no silent drops).
 *
 * SUBTRACTION, NOT A HAND-WRITTEN LIST (B64). Deriving from the schema is what
 * keeps the vocabulary from drifting, and it is also how a key the read face
 * can never emit got in. So the derivation stays and the exceptions are named
 * — one place, with the reason attached.
 */
export const SEARCH_FIELDS: ReadonlySet<string> = new Set(
  [
    ...Object.keys(partialNodeSpecSchema.shape),
    'characters',
    'childCount',
    // The name a row actually carries. `context` is capped to a
    // `contextSummary` on every bounded reader (self-describing-nodes.md), so
    // refusing this name while emitting the field was the same lie as
    // accepting `context` and deleting it — pointed the other way.
    'contextSummary',
    // Same rule, same reason (I85): a row that carries a `position` also
    // carries the frame that position is measured in, so the name has to be
    // askable.
    'positionFrame',
  ].filter(f => !SEARCH_UNPROJECTABLE.has(f)),
)

/**
 * What a rejected entry is told about `context` (B64).
 *
 * Naming the substitute is the whole point. "search does not project
 * `context`" on its own is baffling next to a `get_node` that returns it, and
 * a caller who reads that has no idea the note is still reachable.
 */
const CONTEXT_REDIRECT =
  ' `context` is a real NodeSpec field, but a bounded reader carries the ' +
  'capped `contextSummary` in its place — ask for that here, or ask ' +
  'get_node / get_nodes for the note in full.'

/** What an unrecognised `fields` entry is told, naming the entries. */
export const searchFieldRejection = (
  unknown: readonly string[],
): string =>
  'search does not project ' +
  unknown.map(f => '`' + f + '`').join(', ') +
  '. `fields` is an exact allow-list, so an entry it cannot supply would ' +
  'come back missing and read as a node that does not carry it. The names ' +
  'it takes are: ' +
  [...SEARCH_FIELDS].sort().join(', ') +
  '.' +
  (unknown.includes('context') ? CONTEXT_REDIRECT : '')

/**
 * Params for `search`: flat, paginated node search (Rule A).
 * `scope` selects where the plugin scans; the SERVER applies `match`
 * (the list mixin), `fields` projection, and the opaque cursor + `limit`.
 * `pageId` / `nodeId` qualify the page / node scopes respectively.
 *
 * `depth` bounds the SCAN SCOPE — how deep into each root the plugin
 * traverses — NOT the output shape: results always stay a flat Rule-A list
 * (search is a list read, not a tree read). `-1` (or omitted) scans the whole
 * subtree; `depth=0` scans only the root(s); `depth=N` descends N levels.
 *
 * STRICT (Decision C2): an unknown top-level key is rejected — see
 * SEARCH_UNKNOWN_KEY above. This only reaches the wire because
 * `registerFileTool` hands the SCHEMA to the MCP server, not its `.shape`; a
 * shape is re-wrapped in a plain `z.object`, which would strip the key again.
 */
export const searchParamsSchema = z
  .object({
    ...fileTargetParamsSchema.shape,
    scope: searchScopeSchema
      .optional()
      .describe(
        'Where to scan: document (default) | page | node | selection.',
      ),
    pageId: z
      .string()
      .optional()
      .describe(
        'Page to scan when scope=page (also restricts a document scan).',
      ),
    nodeId: z
      .string()
      .optional()
      .describe('Node subtree to scan when scope=node.'),
    depth: z
      .number()
      .int()
      .optional()
      .describe(
        'Scan-scope depth: how deep the plugin traverses each root. -1 (default) = whole subtree; 0 = root(s) only; N = N levels deep. Results stay a flat list.',
      ),
    ...listReadParamsSchema.shape,
    // Same shape the mixin gives it, described where the vocabulary is known
    // (I58). The names are checked in the handler rather than here, so a
    // `batch` entry and a direct call are refused on the same terms as an MCP
    // call.
    fields: listReadParamsSchema.shape.fields.describe(
      'Exact allow-list of fields per result — an entry outside the vocabulary is REFUSED, never dropped. Any NodeSpec field except `context`, plus `characters` (a TEXT node’s copy), `childCount` (how many children the result has — the way to rebuild the tree from this flat list) `contextSummary` (the capped note a search row carries; ask get_node for the note in full) and `positionFrame` (the frame a row’s `position` is measured in — a search row’s is ABSOLUTE, a get_node tree’s is parent-relative).',
    ),
    // `profile` rides here rather than on listReadParamsSchema: the presets are
    // NodeSpec field sets, so they mean something for `search`'s node results and
    // nothing for a style or font list. Putting it on the shared list mixin would
    // hand it to every future list read by accident.
    profile: profileSchema
      .optional()
      .describe(
        'Named field preset for each result: minimal | layout | style | text | full. `fields` wins when both are given.',
      ),
  })
  .strict(SEARCH_UNKNOWN_KEY)

// ---------------------------------------------------------------------------
// Session / utility tools
// ---------------------------------------------------------------------------

/** Params for `status`: no params — reads connection/document state. */
export const statusParamsSchema = strictParams({
  ...identityHeadersSchema.shape,
})

/** Params for `get_selection`: reads the current selection of the target file. */
export const getSelectionParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
})

/**
 * Params for `list_pages`: document + page enumeration (Rule A; bounded by principle 13).
 * The page set is server-side paginated through the shared limit+cursor contract
 * (`limit` defaults to 100, `cursor` continues when `truncated`) — `docName`
 * stays on the envelope alongside the bounded page.
 */
export const listPagesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  ...listPaginationParamsSchema.shape,
})

/** Params for `set_selection`: replace the current Figma selection. */
export const setSelectionParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeIds: z
    .array(z.string())
    .describe(
      'Node IDs to select. Pass an empty array to clear the selection.',
    ),
})

// ---------------------------------------------------------------------------
// Write tools — structure (delete / focus)
// ---------------------------------------------------------------------------

/**
 * Params for `delete_node`: remove a node from the document.
 *
 * A PAGE is a valid target, and saying so is the point of the description below
 * (I57): scratch pages are the normal by-product of a build, and an agent that
 * does not know this tool removes one leaves them behind or reaches for a page
 * tool that does not exist. The M4 guard governs — the last page cannot go, and
 * deleting the CURRENT page moves the session to a neighbour first and reports
 * where it landed.
 */
export const deleteNodeParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .describe(
      'ID of the node to delete. A PAGE id is a valid target — this is how a scratch page is cleaned up. Two guards: the LAST remaining page is refused, and deleting the CURRENT page switches the session to a neighbouring page first, then reports the new `currentPageId`.',
    ),
})

/**
 * Params for `set_focus`: scroll and zoom the viewport so the given nodes are
 * in view. set_focus is the viewport WRITER — the viewport is READ via `status`
 * (which now returns the live viewport). This moves the CANVAS only — it does
 * not change the selection (pair with set_selection for that).
 */
export const setFocusParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeIds: z
    .array(z.string())
    .describe(
      'Node IDs to scroll and zoom into view. Ids that do not resolve are skipped.',
    ),
})

/**
 * Params for `clone_node`: duplicate a node, optionally into a parent at an
 * index, optionally `count` times. Returns one entry per clone.
 */
export const cloneNodeParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z.string().describe('ID of the node to clone.'),
  parentId: z
    .string()
    .optional()
    .describe(
      "Parent to append the clone(s) under. Omit to keep the source's parent.",
    ),
  index: z
    .number()
    .int()
    .optional()
    .describe(
      'Insertion index of the clone(s) within the parent. Omit to append last.',
    ),
  count: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'How many clones to make (default 1). Each is a fresh copy.',
    ),
})

/**
 * Params for `reparent_node`: move a node under a new parent (re-flows under
 * the new parent's layout), optionally at a specific index.
 */
export const reparentNodeParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .describe('ID of the node to reparent.'),
  parentId: z
    .string()
    .describe(
      'ID of the new parent to move the node into.',
    ),
  index: z
    .number()
    .int()
    .optional()
    .describe(
      'Insertion index within the new parent. Omit to append last.',
    ),
})

/**
 * Params for `reorder_children`: set the child order of a parent. `nodeIds` is
 * the desired full order; the plugin set-equality validates it against the
 * parent's actual children (warns on mismatch, never throws — principle 10).
 */
export const reorderChildrenParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  parentId: z
    .string()
    .describe(
      'ID of the parent whose children to reorder.',
    ),
  nodeIds: z
    .array(z.string())
    .describe(
      "Child IDs in the desired order. Should be the parent's full child set; mismatches warn.",
    ),
})

/**
 * Params for `boolean_op`: combine ≥2 nodes into a BooleanOperationNode via
 * union/subtract/intersect/exclude.
 */
export const booleanOpParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  op: z
    .enum(['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE'])
    .describe('The boolean operation to apply.'),
  nodeIds: z
    .array(z.string())
    .min(2)
    .describe('Node IDs to combine (at least 2).'),
  parentId: z
    .string()
    .optional()
    .describe(
      "Parent for the result. Omit to use the first node's parent.",
    ),
})

/** Params for `flatten`: flatten one or more nodes into a single vector. */
export const flattenParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeIds: z
    .array(z.string())
    .min(1)
    .describe('Node IDs to flatten into one vector.'),
  parentId: z
    .string()
    .optional()
    .describe(
      "Parent for the result. Omit to use the first node's parent.",
    ),
})

/** Params for `group_nodes`: group ≥1 existing nodes into a GROUP node. */
export const groupNodesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeIds: z
    .array(z.string())
    .min(1)
    .describe('Node IDs to group (at least 1).'),
  parentId: z
    .string()
    .optional()
    .describe(
      "Parent for the resulting group. Omit to use the first node's parent.",
    ),
})

// ---------------------------------------------------------------------------
// transform_group modifier shapes (LinearRepeatModifier / RadialRepeatModifier)
//
// figma.transformGroup() is typed in @figma/plugin-typings 1.130.0 (repo pins
// 1.123.0 — types not present). Modifier shapes confirmed via live probe
// against real Figma. Principle 11: discriminator + structural fields are plain
// enum/struct (not grammar-routed); numeric scalars are plain z.number()
// (structural op, not an appearance atom).
//
// Confirmed live LINEAR modifier that worked:
//   { type: 'REPEAT', repeatType: 'LINEAR', count: 3, unitType: 'PIXELS', offset: 100, axis: 'HORIZONTAL' }
// ---------------------------------------------------------------------------

const linearRepeatModifierSchema = z
  .object({
    type: z.literal('REPEAT'),
    repeatType: z
      .literal('LINEAR')
      .describe(
        'Linear repeat: replicate nodes in a straight line.',
      ),
    count: z
      .number()
      .int()
      .min(1)
      .describe(
        'Number of repeated copies (including the source).',
      ),
    unitType: z
      .string()
      .describe(
        "Unit for the offset distance (e.g. 'PIXELS').",
      ),
    offset: z
      .number()
      .describe(
        'Distance between repeated instances, in unitType units.',
      ),
    axis: z
      .enum(['HORIZONTAL', 'VERTICAL'])
      .describe('Direction of repetition.'),
  })
  .passthrough()

const radialRepeatModifierSchema = z
  .object({
    type: z.literal('REPEAT'),
    repeatType: z
      .literal('RADIAL')
      .describe(
        'Radial repeat: replicate nodes around a centre point.',
      ),
    count: z
      .number()
      .int()
      .min(1)
      .describe(
        'Number of repeated copies (including the source).',
      ),
  })
  .passthrough()
  .describe(
    'RADIAL modifier shape not live-confirmed; required fields beyond type/repeatType/count pass through to Figma unvalidated.',
  )

/**
 * Discriminated union of supported TransformModifier shapes.
 * Both variants share type:'REPEAT'; discriminated on repeatType.
 *
 * Confirmed live LINEAR example:
 *   { type: 'REPEAT', repeatType: 'LINEAR', count: 3, unitType: 'PIXELS', offset: 100, axis: 'HORIZONTAL' }
 */
export const transformModifierSchema = z.discriminatedUnion(
  'repeatType',
  [linearRepeatModifierSchema, radialRepeatModifierSchema],
)

/**
 * Params for `transform_group`: apply a repeat-pattern transform to ≥1 existing
 * nodes via `figma.transformGroup()` → TransformGroupNode.
 *
 * Ship-gated: the controller must live-verify that `figma.transformGroup` exists
 * in the runtime before shipping this tool. If absent, the tool row is reverted
 * and the count returns to 50. The plugin handler feature-detects (principle 10) and
 * returns a clear error if the function is unavailable.
 *
 * Batch op-set member — same operation-over-existing-ids shape as
 * `boolean_op`, `flatten`, and `group_nodes`.
 */
export const transformGroupParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeIds: z
    .array(z.string())
    .min(1)
    .describe(
      'Node IDs to include in the transform group (at least 1).',
    ),
  parentId: z
    .string()
    .optional()
    .describe(
      "Parent for the result. Omit to use the first node's parent.",
    ),
  modifiers: z
    .array(transformModifierSchema)
    .min(1)
    .describe(
      "One or more repeat-pattern modifiers. Each has type:'REPEAT' and repeatType:'LINEAR'|'RADIAL'. Confirmed LINEAR shape: {type:'REPEAT',repeatType:'LINEAR',count,unitType:'PIXELS',offset,axis:'HORIZONTAL'|'VERTICAL'}.",
    ),
})

// ---------------------------------------------------------------------------
// Write tools — pages
// ---------------------------------------------------------------------------

/** Params for `create_page`: add a new page to the document. */
export const createPageParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  name: z.string().describe('Name for the new page.'),
})

/** Params for `set_current_page`: switch the active page. */
export const setCurrentPageParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  pageId: z
    .string()
    .describe('ID of the page to make current.'),
})

/** Params for `duplicate_page`: clone an existing page, optionally renaming it. */
export const duplicatePageParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  pageId: z
    .string()
    .describe('ID of the page to duplicate.'),
  name: z
    .string()
    .optional()
    .describe(
      'Name for the duplicated page. Defaults to the clone name Figma assigns.',
    ),
})

// ---------------------------------------------------------------------------
// Write tools — node mutation
// ---------------------------------------------------------------------------

/**
 * Params for `update_node`: patch an existing node.
 * `patch` is a partial NodeSpec — only supplied fields are updated;
 * omitted fields are left untouched.
 */
export const updateNodeParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z.string().describe('ID of the node to update.'),
  patch: updateNodePatchSchema.describe(
    'Partial NodeSpec. Only supplied fields are replaced; omitted fields are left unchanged. It carries no `children`: structure moves through create_node / create_tree / reparent_node, never through a patch (I67).',
  ),
})

/**
 * Params for `create_node`: create one node from a full NodeSpec,
 * optionally appended under `parentId` (else the current page).
 *
 * This is the M2 NodeSpec-based shape. It shadows the green-window
 * `create-schemas.ts` version of the same name on purpose; both coexist
 * (this module is NOT barrel-exported) until the create path migrates.
 */
export const createNodeParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  spec: createNodeSpecSchema.describe(
    'The NodeSpec to create. Its `type` selects the Figma node kind. A FRAME that names no `layout` is created as a vertical auto-layout stack, and a `size` it stated is pinned FIXED so the stack cannot hug it away; pass `layout:{mode:"NONE"}` for an absolutely-positioned frame, or any other `layout` to choose your own (then `sizing` is yours to state too).',
  ),
  parentId: z
    .string()
    .optional()
    .describe(
      'ID of the parent to append under. Omit to append to the current page.',
    ),
})

/**
 * Params for `create_tree`: create a recursive tree of nodes.
 * `tree` is a TreeNodeSpec (a NodeSpec with recursive children, or a
 * `{ ref }` pool reference, or an `{ id }` clone-by-id). `refs` is the
 * ref-pool the `{ ref }` nodes resolve against.
 */
export const createTreeParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  tree: treeNodeSpecSchema.describe(
    'The root TreeNodeSpec (recursive children, { ref } reuse, or { id } clone). Every FRAME in the tree that names no `layout` is created as a vertical auto-layout stack, and a `size` it stated is pinned FIXED so the stack cannot hug it away; pass `layout:{mode:"NONE"}` on the ones that position their children absolutely.',
  ),
  parentId: z
    .string()
    .optional()
    .describe(
      'ID of the parent to append under. Omit to append to the current page.',
    ),
  refs: z
    .record(treeNodeSpecSchema)
    .optional()
    .describe(
      'Ref-pool: named TreeNodeSpecs that { ref } children resolve against.',
    ),
})

/**
 * Params for `create_image`: register an image and return its hash. Supply
 * EXACTLY ONE of `url` (fetched by the plugin via createImageAsync) or `bytes`
 * (raw image bytes as a number array, passed to createImage). The handler
 * validates that exactly one is present.
 */
export const createImageParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  url: z
    .string()
    .optional()
    .describe(
      'Image URL to fetch (plugin uses createImageAsync). Provide this OR bytes, not both.',
    ),
  bytes: z
    .array(z.number())
    .optional()
    .describe(
      'Raw image bytes as a number array (plugin uses createImage). Provide this OR url, not both.',
    ),
})

// ---------------------------------------------------------------------------
// Variable tools
// ---------------------------------------------------------------------------

/** Params for `bind_variable`: bind a variable to a node field and/or pin a frame to a variable-collection mode. */
export const bindVariableParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .describe('ID of the node to bind the variable to.'),
  variableId: z
    .string()
    .optional()
    .describe(
      'ID of the variable to bind. Required when `field` is present.',
    ),
  field: z
    .string()
    .optional()
    .describe(
      'Node field to bind (e.g. "fills", "opacity", "itemSpacing"). Required when `variableId` is present, and when `clear` is true.',
    ),
  clear: z
    .boolean()
    .optional()
    .describe(
      'CLEAR the variable binding on `field`, leaving the literal value in place. Pass with `field` and WITHOUT `variableId` — it is the inverse of a binding, spelled like the `clearMode` entry below. Writing a literal over a bound field does NOT unbind it, so this is the only way to take a token off a field (B58).',
    ),
  /**
   * M13 — per-collection explicit mode pin. Keys are collection IDs; values
   * specify which mode to pin by `modeId` (raw id) or `modeName` (resolved
   * plugin-side against the collection's modes list), or `clearMode: true` to
   * clear the pin. The read-back shape (`explicitVariableModes` on NodeSpec)
   * is a `{collectionId: modeId}` map; to re-apply it pass each entry here.
   *
   * Must supply at least one of: `field`+`variableId` OR `mode` (enforced in
   * the handler because .refine() breaks .shape access).
   */
  mode: z
    .record(
      z.object({
        modeId: z.string().optional(),
        modeName: z.string().optional(),
        clearMode: z.boolean().optional(),
      }),
    )
    .optional()
    .describe(
      'Map of collectionId → mode entry. Each entry pins the node to render that collection in the given mode.',
    ),
})

/**
 * Params for `get_variables`: list variables, optionally filtered by
 * collection. Bounded by principle 13 — server-side paginated over the collections list
 * via the shared limit+cursor contract (`limit` defaults to 100, `cursor`
 * continues when `truncated`).
 */
export const getVariablesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  collectionId: z
    .string()
    .optional()
    .describe(
      'Variable collection ID to filter by. Omit to return all collections.',
    ),
  ...listPaginationParamsSchema.shape,
})

/** The four resolved variable data types. */
export const variableTypeSchema = z.enum([
  'COLOR',
  'FLOAT',
  'STRING',
  'BOOLEAN',
])

/**
 * One variable to create inside the collection. `valuesByMode` maps a MODE NAME
 * (matched against the collection's modes) to a value. COLOR values are hex
 * atoms (parsed via the grammar paint face); FLOAT/STRING/BOOLEAN are literals.
 * `aliases` / `scopes` / `codeSyntax` / `hiddenFromPublishing` may also be set on
 * create (parity with update_variables — applied through the same per-variable
 * path, each feature-detected + degraded, principle 10).
 */
export const createVariableSpecSchema = z.object({
  name: z
    .string()
    .describe('Variable name (e.g. "Brand/Primary").'),
  type: variableTypeSchema.describe(
    'Resolved variable type. COLOR values are hex atoms; others are literals.',
  ),
  valuesByMode: z
    .record(z.union([z.string(), z.number(), z.boolean()]))
    .describe(
      'Map of mode NAME → value. COLOR values are hex atoms (e.g. "#3B82F6"); FLOAT/STRING/BOOLEAN are literals. Modes not present in the collection are reported as warnings.',
    ),
  aliases: z
    .record(z.string())
    .optional()
    .describe(
      'Map of mode NAME → target variable ID — sets that mode to a VARIABLE_ALIAS of the target (feature-detected, degrades per principle 10).',
    ),
  scopes: z
    .array(z.string())
    .optional()
    .describe('Variable scopes (e.g. ["ALL_SCOPES"]).'),
  codeSyntax: z
    .record(z.string())
    .optional()
    .describe(
      'Code syntax per platform (keys: WEB | ANDROID | iOS).',
    ),
  hiddenFromPublishing: z
    .boolean()
    .optional()
    .describe(
      'Whether to hide the variable from publishing.',
    ),
})

/**
 * Params for `create_variables`: address a collection (by name or id), then
 * add variables to it with per-mode values. Returns
 * { collectionId, modes, variables:[{id,name}], warnings }.
 *
 * I63 — a name that an existing collection already carries EXTENDS that
 * collection; only an unused name creates one. Exactly one of `collection` /
 * `collectionId` is required, enforced in the handler (INVALID_PARAM) rather
 * than via .refine() so the schema keeps .shape for registerFileTool.
 */
export const createVariablesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  collection: z
    .string()
    .optional()
    .describe(
      'Variable collection NAME. A name no collection carries creates one; a name exactly one collection already carries EXTENDS that collection (and the reply says so). A name carried by SEVERAL collections is refused — pass collectionId instead. Give this OR collectionId, not both.',
    ),
  collectionId: z
    .string()
    .optional()
    .describe(
      'Variable collection ID to add these variables to — the exact address, for a file that already holds several collections of one name. Give this OR collection, not both.',
    ),
  modes: z
    .array(z.string())
    .optional()
    .describe(
      'Mode names for the collection. On a NEW collection the default mode is renamed to the first entry and the rest are added. On an EXISTING collection nothing is renamed (its modes already hold values) — a mode it lacks is added, one it has is used as is.',
    ),
  variables: z
    .array(createVariableSpecSchema)
    .describe(
      'Variables to add to the collection. A name the collection already holds is skipped with a warning — change a value with update_variables.',
    ),
})

/** A single per-variable edit for `update_variables`. */
export const updateVariableSpecSchema = z.object({
  id: z.string().describe('ID of the variable to edit.'),
  valuesByMode: z
    .record(z.union([z.string(), z.number(), z.boolean()]))
    .optional()
    .describe(
      'Map of mode NAME → new value (COLOR = hex atom; else literal).',
    ),
  aliases: z
    .record(z.string())
    .optional()
    .describe(
      'Map of mode NAME → target variable ID — sets that mode to a VARIABLE_ALIAS of the target (feature-detected, degrades per principle 10). Mirrors createVariableSpecSchema for round-trip parity (principle 5).',
    ),
  scopes: z
    .array(z.string())
    .optional()
    .describe('Variable scopes (e.g. ["ALL_SCOPES"]).'),
  codeSyntax: z
    .record(z.string())
    .optional()
    .describe(
      'Code syntax per platform (keys: WEB | ANDROID | iOS).',
    ),
  hiddenFromPublishing: z
    .boolean()
    .optional()
    .describe(
      'Whether to hide the variable from publishing.',
    ),
})

/**
 * Params for `update_variables`: mode lifecycle on an existing collection
 * (addModes / removeModes / renameModes) plus per-variable edits (values,
 * scopes, codeSyntax, hiddenFromPublishing). Each gated member degrades with a
 * warning (principle 10). Returns { collectionId, modes, warnings[] }.
 */
export const updateVariablesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  collectionId: z
    .string()
    .describe('ID of the variable collection to update.'),
  addModes: z
    .array(z.string())
    .optional()
    .describe('Mode names to add to the collection.'),
  removeModes: z
    .array(z.string())
    .optional()
    .describe(
      'Mode names (or IDs) to remove from the collection.',
    ),
  renameModes: z
    .array(
      z.object({
        from: z
          .string()
          .describe(
            'Existing mode name (or ID) to rename.',
          ),
        to: z.string().describe('New mode name.'),
      }),
    )
    .optional()
    .describe('Modes to rename.'),
  variables: z
    .array(updateVariableSpecSchema)
    .optional()
    .describe('Per-variable edits.'),
})

/**
 * Params for `delete_variables`: remove variables AND/OR collections by id.
 * Collections are processed first (removing a collection cascades its variables).
 * Partial success (principle 8): one bad id never sinks the rest. Returns
 * { results:[{id, kind:'variable'|'collection'}], errors:[{id, error}] }.
 *
 * Note: the "at least one of variables/collections must be non-empty" constraint
 * is enforced in the handler (INVALID_PARAM) rather than via .refine() so the
 * schema retains .shape for registerFileTool / MCP SDK registration.
 */
export const deleteVariablesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  variables: z
    .array(z.string())
    .optional()
    .describe('IDs of variables to remove.'),
  collections: z
    .array(z.string())
    .optional()
    .describe(
      'IDs of variable collections to remove (cascades their variables).',
    ),
})

// ---------------------------------------------------------------------------
// Write tools — styles
// ---------------------------------------------------------------------------

/** The four style categories. */
export const styleTypeSchema = z.enum([
  'paint',
  'text',
  'effect',
  'grid',
])

/**
 * One style to create: a paint/text/effect/grid style from a grammar atom value.
 * paint → atomToPaint, text → atomToFont (+loadFont in the plugin), effect →
 * atomToEffect, grid → the grid head.
 */
export const createStyleSpecSchema = z.object({
  type: styleTypeSchema.describe(
    'Style category: paint | text | effect | grid.',
  ),
  name: z.string().describe('Name for the style.'),
  value: z
    .string()
    .describe(
      'The style VALUE as a grammar atom (paint hex/gradient, font(...), shadow(...), columns(...)).',
    ),
  description: z
    .string()
    .optional()
    .describe('Optional style description.'),
})

/**
 * Params for `create_styles`: BATCH-create paint/text/effect/grid styles from
 * grammar atom values with PARTIAL SUCCESS — one entry's failure does not abort
 * the rest. Returns { results:[{id,key,name,type,index}], errors:[{index,error}] }.
 */
export const createStylesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  styles: z
    .array(createStyleSpecSchema)
    .describe('The styles to create (partial success).'),
})

/**
 * One style to edit: looked up by `id` OR by `name` + `type`. A supplied `value`
 * is parsed per the style's category; `newName`/`description` apply directly.
 */
export const updateStyleSpecSchema = z.object({
  id: z
    .string()
    .optional()
    .describe(
      'ID of the style to update (or look it up by name + type).',
    ),
  name: z
    .string()
    .optional()
    .describe(
      'Style name to look up (with `type`) when no `id` is given.',
    ),
  type: styleTypeSchema
    .optional()
    .describe(
      'Style category for name lookup: paint | text | effect | grid.',
    ),
  value: z
    .string()
    .optional()
    .describe(
      'New style VALUE as a grammar atom (parsed per the style category).',
    ),
  newName: z
    .string()
    .optional()
    .describe('New name for the style.'),
  description: z
    .string()
    .optional()
    .describe('New description for the style.'),
})

/**
 * Params for `update_styles`: BATCH-edit existing styles' parsed value, name,
 * and/or description with PARTIAL SUCCESS — one entry's failure does not abort
 * the rest. Returns { results:[{id,index}], errors:[{index,error}] }.
 */
export const updateStylesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  styles: z
    .array(updateStyleSpecSchema)
    .describe('The styles to edit (partial success).'),
})

/**
 * One style entry for `delete_styles`: addressed by `id` OR by `name` + `type`.
 * Mirrors the update_styles entry shape minus value/newName/description.
 */
export const deleteStyleSpecSchema = z.object({
  id: z
    .string()
    .optional()
    .describe(
      'ID of the style to delete (or look it up by name + type).',
    ),
  name: z
    .string()
    .optional()
    .describe(
      'Style name to look up (with `type`) when no `id` is given.',
    ),
  type: styleTypeSchema
    .optional()
    .describe(
      'Style category for name lookup: paint | text | effect | grid.',
    ),
})

/**
 * Params for `delete_styles`: BATCH-delete paint/text/effect/grid styles by id
 * OR by name+type (same addressing as update_styles). Partial success (principle 8): one
 * entry's failure does not abort the rest. No value-convert (principle 11 — deletes carry
 * no grammar). Returns { results:[{id,index}], errors:[{index,error}] }.
 *
 * Per-entry validation (id OR name+type) is enforced in the handler so the schema
 * retains .shape for registerFileTool / MCP SDK registration (avoids the ZodEffects
 * .shape-spreading caveat hit in M1a).
 */
export const deleteStylesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  styles: z
    .array(deleteStyleSpecSchema)
    .describe('The styles to delete (partial success).'),
})

/**
 * Params for `apply_style`: bind a style to a node field via
 * setFillStyleIdAsync / setStrokeStyleIdAsync / setTextStyleIdAsync /
 * setEffectStyleIdAsync / setGridStyleIdAsync. Returns { id, warnings[] }.
 */
export const applyStyleParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .describe('ID of the node to apply the style to.'),
  styleId: z.string().describe('ID of the style to apply.'),
  field: z
    .enum(['fill', 'stroke', 'text', 'effect', 'grid'])
    .describe(
      'Which field to bind: fill | stroke | text | effect | grid.',
    ),
})

// ---------------------------------------------------------------------------
// Read tools — design system (styles / components / fonts)
// ---------------------------------------------------------------------------

/**
 * Params for `get_styles`: list local styles, optionally narrowed to one
 * category or a single style ID. Bounded by principle 13 — server-side paginated via the
 * shared limit+cursor contract (`limit` defaults to 100, `cursor` continues when
 * `truncated`).
 */
export const getStylesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  type: z
    .enum(['paint', 'text', 'effect', 'grid'])
    .optional()
    .describe(
      'Filter to one style category. Omit for all.',
    ),
  id: z
    .string()
    .optional()
    .describe('A specific style ID to fetch.'),
  ...listPaginationParamsSchema.shape,
})

/**
 * Params for `get_components`: list local + remote components, optionally
 * filtered by a name substring. Bounded by principle 13 — the flattened list is paged
 * server-side via the shared limit+cursor mixin. `includeRemote` (default
 * **false**) gates the O(document) all-instances remote-discovery scan that
 * timed out live on a real UI-kit document; default false returns only the
 * cheap LOCAL component/set scan.
 */
export const getComponentsParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  query: z
    .string()
    .optional()
    .describe(
      'Case-insensitive substring filter on component/set name.',
    ),
  includeRemote: z
    .boolean()
    .optional()
    .describe(
      'Also discover library/remote components by scanning every instance (O(document) — can be slow on large docs). Defaults to false: only LOCAL components are scanned.',
    ),
  ...listPaginationParamsSchema.shape,
})

/**
 * Params for `list_fonts`: enumerate available fonts grouped by family,
 * optionally filtered by a family-name substring. Bounded by principle 13 — the host
 * font list is large, so this read is server-side paginated (over the
 * post-`query` list) via the shared limit+cursor contract (`limit` defaults to
 * 100, `cursor` continues when `truncated`).
 */
export const listFontsParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  query: z
    .string()
    .optional()
    .describe(
      'Case-insensitive substring filter on font family name.',
    ),
  ...listPaginationParamsSchema.shape,
})

// ---------------------------------------------------------------------------
// Read tools — node metadata & prototype
// ---------------------------------------------------------------------------

/**
 * Params for `get_reactions`: read a node's prototype reactions. Bounded by
 * principle 13 — server-side paginated via the shared limit+cursor contract (`limit`
 * defaults to 100, `cursor` continues when `truncated`); the principle 10 degrade
 * `warnings` still ride on the success envelope.
 */
export const getReactionsParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .describe(
      'The node whose prototype reactions to read.',
    ),
  ...listPaginationParamsSchema.shape,
})

/** Params for `get_plugin_data`: read a node's plugin data. */
export const getPluginDataParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .describe('The node to read plugin data from.'),
  namespace: z
    .string()
    .optional()
    .describe(
      "Shared plugin-data namespace. Omit to read this plugin's own data only.",
    ),
})

/** Params for `set_plugin_data`: write a single plugin-data key on a node. */
export const setPluginDataParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .describe('The node to write plugin data to.'),
  key: z.string().describe('The plugin-data key to set.'),
  value: z
    .string()
    .describe(
      'The value to store. Pass an empty string to clear the key.',
    ),
  namespace: z
    .string()
    .optional()
    .describe(
      "Shared plugin-data namespace. Omit to write this plugin's own data.",
    ),
})

/** Params for `set_reactions`: replace a node's prototype reactions. */
export const setReactionsParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .describe('The node whose prototype reactions to set.'),
  reactions: z
    .array(z.any())
    .describe(
      'Prototype reactions to set: opaque reaction objects matching the get_reactions output shape.',
    ),
})

// ---------------------------------------------------------------------------
// Handoff — annotations
// ---------------------------------------------------------------------------

/**
 * Params for `get_annotations`: read a node's (or the selection's) annotations.
 * Bounded by principle 13 — server-side paginated via the shared limit+cursor contract
 * (`limit` defaults to 100, `cursor` continues when `truncated`); the
 * editorType-gated principle 10 degrade `warnings` still ride on the success envelope.
 */
export const getAnnotationsParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .optional()
    .describe(
      "Node whose annotations to read. Omit to read the current selection's annotations.",
    ),
  ...listPaginationParamsSchema.shape,
})

/** Params for `set_annotations`: replace a node's annotations. */
export const setAnnotationsParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .describe('The node whose annotations to set.'),
  annotations: z
    .array(z.any())
    .describe(
      'Annotations to set: objects matching the get_annotations output shape.',
    ),
})

// ---------------------------------------------------------------------------
// Read tools — export
// ---------------------------------------------------------------------------

/** Params for `export`: render a node to PNG/JPG/SVG/PDF. */
export const exportParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z.string().describe('The node to export.'),
  format: z
    .enum(['PNG', 'JPG', 'SVG', 'PDF'])
    .optional()
    .describe('Export format (default PNG).'),
  scale: z
    .number()
    .positive()
    .optional()
    .describe(
      'Raster scale factor (default 1; ignored for SVG/PDF).',
    ),
  outPath: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Write the render to this file and return its path instead of the ' +
        'bytes. A path ending in "/" (or naming an existing directory) is ' +
        'treated as a directory and the file is named after the node. ' +
        'Parent directories are created. Without it the render comes back ' +
        'inline, which only a host can display — an agent never sees the ' +
        'base64 and cannot save it.',
    ),
})

// ---------------------------------------------------------------------------
// Write tools — components & instances
// ---------------------------------------------------------------------------

/**
 * Params for `create_component`: PROMOTE-ONLY (un-overloaded per the spec's
 * single-node-promote decision). Componentizes an existing node via
 * createComponentFromNode(); optionally renames / sets its description. To build
 * a node first, use create_node / create_tree, then promote the returned id.
 */
export const createComponentParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  nodeId: z
    .string()
    .describe(
      'Existing node to componentize via createComponentFromNode().',
    ),
  name: z
    .string()
    .optional()
    .describe('Name for the resulting component.'),
  description: z
    .string()
    .optional()
    .describe('Description for the resulting component.'),
})

/** A single component-property definition to add (BOOLEAN/TEXT/INSTANCE_SWAP/SLOT). */
export const componentPropertyDefSchema = z.object({
  name: z.string().describe('Property name.'),
  type: z
    .enum(['BOOLEAN', 'TEXT', 'INSTANCE_SWAP', 'SLOT'])
    .describe('Property type.'),
  defaultValue: z
    .union([z.string(), z.boolean()])
    .describe(
      'Default value (boolean for BOOLEAN, string for TEXT, "" for SLOT). INSTANCE_SWAP takes a component NODE ID — a `key` is accepted too and resolved for you, but Figma itself stores the id.',
    ),
  targetNodeId: z
    .string()
    .optional()
    .describe(
      'Descendant node to bind this property to via componentPropertyReferences. ' +
        'Omitting it adds the property but leaves it unbound — set_instance will be inert (a warning is emitted).',
    ),
  field: z
    .enum(['characters', 'visible', 'mainComponent'])
    .optional()
    .describe(
      "Which field on the target node to drive. Inferred from type when omitted: TEXT→'characters', BOOLEAN→'visible', INSTANCE_SWAP→'mainComponent'.",
    ),
})

/** A single component-property edit (rename / change default). */
export const componentPropertyEditSchema = z.object({
  name: z
    .string()
    .describe('Existing property name to edit.'),
  newName: z
    .string()
    .optional()
    .describe('Rename the property.'),
  defaultValue: z
    .union([z.string(), z.boolean()])
    .optional()
    .describe('New default value.'),
})

/**
 * Params for `update_component`: add/edit/delete componentPropertyDefinitions,
 * set the description, and (gated, principle 10) expose nested instances.
 */
export const updateComponentParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  componentId: z
    .string()
    .describe(
      'ID of the component (or component set) to update.',
    ),
  add: z
    .array(componentPropertyDefSchema)
    .optional()
    .describe('Property definitions to add.'),
  edit: z
    .array(componentPropertyEditSchema)
    .optional()
    .describe(
      'Property definitions to edit (rename / new default).',
    ),
  delete: z
    .array(z.string())
    .optional()
    .describe(
      'Component properties to REMOVE, by the canonical id ("Show date#453:63") or by the bare name ("Show date") when only one property carries it. An ambiguous name, an unknown one, and a removal Figma refuses (SLOT properties, a set\'s variant properties) each come back named in warnings[] — never as a silent ok. The reply\'s `properties` is the list AFTER the removal.',
    ),
  description: z
    .string()
    .optional()
    .describe('New description for the component.'),
  expose: z
    .array(z.string())
    .optional()
    .describe(
      'Nested instance node IDs to expose (principle 10: degrades with a warning if unsupported).',
    ),
  slots: z
    .array(slotEntrySchema)
    .optional()
    .describe(
      "Slots to CREATE inside this component. Each entry becomes a new empty SLOT node (named accordingly) that instances fill per-screen. An entry is either a bare NAME, or `{name, ...spec}` where the spec is update_node's own patch with `name` required — every field it accepts is accepted here, in the same atom grammar (inline var()/style() wrappers included), and applied to the fresh slot. `fills`, `sizing` and `size` are the ones that make a slot usable in one call, since a created slot is born 100×100 FIXED with an opaque #FFFFFF fill — but `radius`, `opacity`, `strokes`, `effects` and the rest land too. An entry that names no `layout` — a bare name included — is created as a vertical auto-layout stack, and a `size` it stated is pinned FIXED so the stack cannot hug it away; pass `layout:{mode:'NONE'}` (or any other layout) to choose otherwise. An entry may also carry `parentId` — a node INSIDE this same component that can have children — and the slot is moved there after it is created; a target that is missing, outside the component, or unable to hold children leaves the slot at the component root and warns saying which. Principle 10: degrades with a warning if createSlot is unavailable; a field the SLOT cannot take is named in warnings[] (attributed to the slot) while the slot is still created, named, and given its other fields.",
    ),
})

/** Params for `combine_variants`: combine ≥2 components into a variant set. */
export const combineVariantsParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  componentIds: z
    .array(z.string())
    .min(2)
    .describe('Component IDs to combine (at least 2).'),
  parentId: z
    .string()
    .optional()
    .describe(
      "Parent for the resulting set. Omit to use the first component's parent.",
    ),
  name: z
    .string()
    .optional()
    .describe('Name for the resulting component set.'),
})

/**
 * Params for `swap_component`: point an instance at a different main component.
 * Remote-capable: provide EITHER `mainComponentId` (a LOCAL component node id —
 * resolved directly) OR `key` (a component KEY — resolved via
 * importComponentByKeyAsync, gated (principle 10): if the import fails the swap degrades with
 * a warning). At least one is required. If BOTH are given the LOCAL
 * `mainComponentId` WINS (it needs no async import).
 */
export const swapComponentParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  instanceId: z
    .string()
    .describe('ID of the instance to swap.'),
  mainComponentId: z
    .string()
    .optional()
    .describe(
      'LOCAL component node id to swap to. Wins over `key` if both are given.',
    ),
  key: z
    .string()
    .optional()
    .describe(
      'Component KEY to swap to (remote/library) — resolved via importComponentByKeyAsync (principle 10). Used when `mainComponentId` is absent.',
    ),
})

/**
 * Params for `set_instance`: set instance properties (variant + BOOLEAN / TEXT /
 * INSTANCE_SWAP) and/or apply per-node overrides.
 */
export const setInstanceParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  instanceId: z
    .string()
    .describe('ID of the instance to configure.'),
  properties: z
    .record(z.union([z.string(), z.boolean()]))
    .optional()
    .describe(
      'Property values to set via setProperties (variant + BOOLEAN/TEXT/INSTANCE_SWAP).',
    ),
  overrides: z
    .array(
      z.object({
        path: z
          .string()
          .describe('Override target node id / path.'),
        field: z.string().describe('Field to override.'),
        value: z
          .string()
          .describe('Override value (atom string).'),
      }),
    )
    .optional()
    .describe(
      'Per-node overrides (NOT YET APPLIED — currently degrades with a warning).',
    ),
})

// ---------------------------------------------------------------------------
// The one generic batch (D3) — N WRITE ops over existing targets, in order
// ---------------------------------------------------------------------------

/**
 * The WRITE commands `batch` can fan out over. These are the existing
 * mutation tools (D3: "N ops over EXISTING targets"). New-node creation
 * (create_node / create_tree / create_from_svg / create_image /
 * create_component) is deliberately EXCLUDED — chaining new nodes stays
 * create_tree's job (ref-pool). The strings match COMMANDS exactly so a
 * heterogeneous entry's `op` dispatches straight through the plugin's
 * command switch.
 */
export const batchOpSchema = z.enum([
  'update_node',
  'delete_node',
  'set_selection',
  'set_focus',
  'reparent_node',
  'reorder_children',
  'clone_node',
  'boolean_op',
  'flatten',
  'group_nodes',
  'transform_group',
  'apply_style',
  'update_component',
  'combine_variants',
  'swap_component',
  'set_instance',
  'bind_variable',
  'create_styles',
  'update_styles',
  'delete_styles',
  'create_variables',
  'update_variables',
  'delete_variables',
  'set_plugin_data',
  'set_reactions',
  'set_annotations',
  'create_page',
  'set_current_page',
  'duplicate_page',
])

/**
 * One batch entry. `op` (optional) overrides the top-level default for THIS
 * entry; if omitted it falls back to the top-level `op`. The remaining fields
 * are that op's own params (`nodeId`/`instanceId`/`patch`/…), validated by the
 * op's individual handler — so this schema is permissive (passthrough) and the
 * per-op param shape is enforced where each command already enforces it.
 */
export const batchEntrySchema = z
  .object({
    op: batchOpSchema
      .optional()
      .describe(
        'Op for this entry. Overrides the top-level op; falls back to it when omitted.',
      ),
  })
  .passthrough()

/**
 * Params for `batch`: one or mixed WRITE ops over N existing targets, executed
 * in array order with PARTIAL SUCCESS (D3). A top-level `op` sets the default
 * op for every entry (homogeneous: same op, N targets); each entry may override
 * it with its own `op` (heterogeneous). Returns
 * `{ results: [{index, op, ok, result|error}], errors: [{index, op, error}] }`
 * — one entry's failure does NOT abort the rest.
 */
export const batchParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  op: batchOpSchema
    .optional()
    .describe(
      'Default op applied to every entry that does not set its own `op` (homogeneous batch).',
    ),
  ops: z
    .array(batchEntrySchema)
    .min(1)
    .describe(
      "Entries to execute in order. Each is the op's params; set a per-entry `op` to override the default.",
    ),
})

// ---------------------------------------------------------------------------
// Component index tools
// ---------------------------------------------------------------------------

export const searchComponentsParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  query: z
    .string()
    .describe(
      'Search text matched against component name/description.',
    ),
  type: z
    .enum(['COMPONENT', 'COMPONENT_SET'])
    .optional()
    .describe('Filter by node type.'),
  limit: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Max results (default 25).'),
})

export const reindexParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
})

// ---------------------------------------------------------------------------
// Change feed tool
// ---------------------------------------------------------------------------

/**
 * Params for `pull_changes` (change-feed.md): a DESTRUCTIVE drain of this
 * file's server-side change buffer. Non-idempotent — a second immediate call
 * returns an empty `ok`.
 */
export const pullChangesParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  limit: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'Max ENTRIES (ids) this call returns (default 100). Entries beyond it stay buffered — call again; there is no cursor, because consumption IS the position. When it truncates, `remaining` maps where the rest are.',
    ),
  detail: z
    .enum(['folded', 'runs'])
    .optional()
    .describe(
      "'folded' (default): one net effect per id — op, the union of changed props, the final value of each, and src. 'runs': the same entries carrying runs[] instead, oldest first, each with its own op/props/set/src — how it got here, and whether your own write survived. Costs more tokens per entry; ask for it deliberately.",
    ),
})

// ---------------------------------------------------------------------------
// Status monitor tool
// ---------------------------------------------------------------------------

/**
 * Params for `report_status`: a fire-and-forget, file-scoped status push
 * (status-monitor.md). Display-only — it never reaches `code.ts`/`figma.*`.
 */
export const reportStatusParamsSchema = strictParams({
  ...fileTargetParamsSchema.shape,
  text: z
    .string()
    .describe(
      'One-line, human-meaningful status shown in the plugin panel.',
    ),
  level: z
    .enum(['normal', 'error'])
    .optional()
    .describe(
      'normal (default) or error (red dot). Busy is automatic.',
    ),
  label: z
    .string()
    .optional()
    .describe(
      'Optional friendly name for this agent; defaults to agentType or "Agent".',
    ),
})
export type ReportStatusInput = z.infer<
  typeof reportStatusParamsSchema
>

// ---------------------------------------------------------------------------
// Feedback tool
// ---------------------------------------------------------------------------

/**
 * Params for `record_feedback`: record a piece of friction or a proposal into
 * the local feedback queue.
 */
export const recordFeedbackParamsSchema = strictParams({
  ...identityHeadersSchema.shape,
  category: z
    .enum(FEEDBACK_CATEGORIES)
    .describe(
      "Which feedback stream this belongs to. Routes to that stream's GitHub issue.",
    ),
  title: z
    .string()
    .describe(
      'One-line summary of the friction. Becomes the GitHub comment heading.',
    ),
  description: z
    .string()
    .describe(
      'What happened, in natural language — what you did, what you expected, what you got.',
    ),
  tool: z
    .string()
    .optional()
    .describe(
      'The tool/command involved, if this is tool-specific (e.g. "resize_node").',
    ),
})

export const listFeedbackParamsSchema = strictParams({
  ...identityHeadersSchema.shape,
  ...listPaginationParamsSchema.shape,
})

export const sendFeedbackParamsSchema = strictParams({
  ...identityHeadersSchema.shape,
  send: z
    .array(z.string())
    .describe('Backlog item paths to file to GitHub.'),
  add: z
    .object({
      category: z.enum(FEEDBACK_CATEGORIES),
      title: z.string(),
      description: z.string(),
    })
    .optional()
    .describe(
      'A new human-authored item (the gate\'s free-text "something else") to record and file.',
    ),
  identity: z
    .enum(['anonymous', 'github'])
    .optional()
    .describe(
      'Override the remembered identity for this send.',
    ),
})

export const discardFeedbackParamsSchema = strictParams({
  ...identityHeadersSchema.shape,
  paths: z
    .array(z.string())
    .describe(
      "Backlog item paths to hard-delete unsent (the gate's Discard).",
    ),
})

export const githubAuthStartParamsSchema = strictParams({
  ...identityHeadersSchema.shape,
})

export const githubAuthPollParamsSchema = strictParams({
  ...identityHeadersSchema.shape,
})
