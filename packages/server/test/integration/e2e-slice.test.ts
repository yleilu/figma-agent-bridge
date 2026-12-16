// e2e-slice.test.ts — the M2 vertical slice over the REAL relay with the mock
// plugin (headless, CI). Proves the 4 slice tools end-to-end:
//   get_node (NodeSpec read) · inspect (budget + receipt) ·
//   update_node (round-trip: server parses, plugin assigns) ·
//   bind_variable (degrade / error / happy + var() read-back).
//
// Same startRelay + createMockPlugin + createFigmaClient pattern as the other
// integration suites, so no Figma is needed.

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'bun:test'
import type { Server } from 'bun'
import YAML from 'yaml'
import {
  startRelay,
  stopRelay,
} from '@figma-agent-bridge/relay/relay'
import { createFigmaClient } from '@figma-agent-bridge/server/figma-client'
import type {
  FigmaClient,
  ScopedFigmaClient,
} from '@figma-agent-bridge/server/figma-client'
import {
  handleGetNode,
  handleGetNodes,
  handleInspect,
  handleListPages,
} from '@figma-agent-bridge/server/tools/read'
import { estimateTokens } from '@figma-agent-bridge/server/read/budget'
import { handleUpdateNode } from '@figma-agent-bridge/server/tools/update'
import { handleCreateNode } from '@figma-agent-bridge/server/tools/create-node'
import { handleSearch } from '@figma-agent-bridge/server/tools/search'
import {
  handleGetSelection,
  handleSetSelection,
} from '@figma-agent-bridge/server/tools/selection'
import {
  handleBindVariable,
  handleGetVariables,
  handleGetStyles,
  handleGetComponents,
  handleListFonts,
} from '@figma-agent-bridge/server/tools/design-system'
import {
  handleCreateVariables,
  handleUpdateVariables,
  handleDeleteVariables,
  handleCreateStyles,
  handleUpdateStyles,
  handleDeleteStyles,
  handleApplyStyle,
} from '@figma-agent-bridge/server/tools/design-system-authoring'
import { handleExport } from '@figma-agent-bridge/server/tools/export'
import {
  handleGetReactions,
  handleGetPluginData,
  handleGetAnnotations,
  handleSetAnnotations,
} from '@figma-agent-bridge/server/tools/metadata'
import { createMockPlugin } from '../mocks/mock-plugin'

const TEST_PORT = 3101
const RELAY_URL = `ws://localhost:${TEST_PORT}`
const TEST_CHANNEL = 'e2e-slice-channel'
const FK = 'fk-slice'

describe('M2 vertical slice e2e (mock plugin over real relay)', () => {
  let server: Server<{ id: string }>
  let client: FigmaClient
  let scoped: ScopedFigmaClient
  let plugin: ReturnType<typeof createMockPlugin> | null =
    null

  beforeEach(async () => {
    server = startRelay(TEST_PORT)
    client = createFigmaClient(RELAY_URL)
    plugin = createMockPlugin({
      relayUrl: RELAY_URL,
      channel: TEST_CHANNEL,
      documentName: 'Slice Doc',
      pageName: 'Main',
      fileKey: FK,
    })
    await plugin.start()
    await client.joinChannel(TEST_CHANNEL, FK)
    scoped = client.forFile(FK)
  })

  afterEach(() => {
    if (plugin !== null) {
      plugin.stop()
      plugin = null
    }
    client.disconnect()
    stopRelay(server)
  })

  // 1 — get_node emits NodeSpec (atom-grammar leaves, child id-stubs)
  it('get_node emits a NodeSpec with atom fills and child id-stubs', async () => {
    const result = await handleGetNode(
      { nodeId: '1:42', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(spec.type).toBe('FRAME')
    const fills = spec.fills as string[]
    // atom string, not a raw JSON_REST_V1 paint object.
    expect(typeof fills[0]).toBe('string')
    expect(fills[0]).toMatch(/#FFFFFF/)
    // children collapsed to drillable id-stubs at depth 0.
    const children = spec.children as {
      id: string
      childCount: number
    }[]
    expect(children[0].id).toBe('1:43')
    expect(children[0]).toHaveProperty('childCount')
  })

  // 2 — inspect budget + receipt
  it('inspect returns a truncation receipt under a tight budget', async () => {
    const result = await handleInspect(
      { nodeId: '1:42', budget: 50 },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      view: Record<string, unknown>
      truncated: { id: string; childCount: number }[]
    }
    expect(out.view).toBeDefined()
    expect(out.truncated.length).toBeGreaterThan(0)
    for (const entry of out.truncated) {
      expect(typeof entry.id).toBe('string')
      expect(entry.id.length).toBeGreaterThan(0)
    }
  })

  it('inspect with no budget + no depth defaults to depth=0', async () => {
    const result = await handleInspect(
      { nodeId: '1:42' },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      view: { children: { childCount: number }[] }
    }
    expect(out.view.children[0]).toHaveProperty(
      'childCount',
    )
  })

  // 2b — B51: a PAGE-rooted inspect is a read like any other. It used to ignore
  // `depth` outright (depth:2 returned output byte-identical to depth:1), give
  // every child `size: [0,0]`, and report `truncated: []` while a whole level
  // was missing.
  describe('page-rooted inspect (B51)', () => {
    type PageView = {
      view: {
        type: string
        size?: [number, number]
        children: {
          id: string
          size?: [number, number]
          childCount?: number
          children?: unknown[]
        }[]
      }
      truncated: { id: string; childCount: number }[]
    }
    const atDepth = async (
      depth: number,
    ): Promise<PageView> => {
      const result = await handleInspect(
        { pageId: 'page:1', depth },
        scoped,
      )
      return YAML.parse(result.content[0].text) as PageView
    }

    it('omits `size` on the PAGE itself — a page has none', async () => {
      const out = await atDepth(0)
      expect(out.view.type).toBe('PAGE')
      expect(out.view.size).toBeUndefined()
    })

    it('serves the children their REAL size, never [0,0]', async () => {
      const out = await atDepth(0)
      expect(out.view.children[0].size).toEqual([320, 200])
    })

    it('names the level it did not deliver', async () => {
      const out = await atDepth(0)
      expect(out.truncated).toEqual([
        { id: '1:42', childCount: 3 },
      ])
    })

    it('honours depth: deeper reads differ', async () => {
      const one = await atDepth(1)
      const two = await atDepth(2)
      expect(JSON.stringify(one)).not.toBe(
        JSON.stringify(two),
      )
      // depth 1 → the frame is full, its children are stubs.
      const frameAtOne = one.view.children[0]
      expect(frameAtOne.children).toHaveLength(3)
      expect(
        (
          frameAtOne.children as { childCount?: number }[]
        )[0].childCount,
      ).toBe(0)
      // depth 2 → those children are full nodes, no childCount key.
      const frameAtTwo = two.view.children[0]
      expect(
        (
          frameAtTwo.children as { childCount?: number }[]
        )[0].childCount,
      ).toBeUndefined()
    })

    // …and the FRAME-rooted receipt errs the other way no more. A depth-0 read
    // of the card stubs its three leaf children: they are in the view, and
    // drilling into one yields no further level, so naming them as lost
    // over-reports a cut that did not happen.
    it('never receipts a stub that hides nothing', async () => {
      const result = await handleInspect(
        { nodeId: '1:42', depth: 0 },
        scoped,
      )
      const out = YAML.parse(result.content[0].text) as {
        view: { children: { childCount: number }[] }
        truncated: { id: string; childCount: number }[]
      }
      expect(out.view.children).toHaveLength(3)
      for (const child of out.view.children) {
        expect(child.childCount).toBe(0)
      }
      expect(out.truncated).toEqual([])
    })
  })

  // 3 — full round-trip: get_node → edit → update_node → mock echoes CONVERTED
  it('round-trips a fill edit through the relay: server parses, plugin assigns', async () => {
    // Read the node as a NodeSpec.
    const read = await handleGetNode(
      { nodeId: '1:42', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as {
      fills: string[]
    }
    expect(spec.fills[0]).toMatch(/#FFFFFF/)

    // Edit the fill to a fresh literal and write it back through the REAL
    // handler. (The card's read-back fill is var-bound — see the fixture — so
    // we write a fresh literal, not the var() atom, which the writer would
    // resolve to a literal anyway by the documented principle 5 asymmetry.)
    const updated = await handleUpdateNode(
      { nodeId: '1:42', patch: { fills: ['#FF0000'] } },
      scoped,
    )

    // The mock echoes the CONVERTED spec (Figma objects, not atom strings), so
    // handleUpdateNode's OWN result proves the server parsed the atom and the
    // plugin only assigned — asserted on the real handler output.
    const reply = JSON.parse(updated.content[0].text) as {
      spec: { fills: { type: string; color: unknown }[] }
    }
    expect(reply.spec.fills[0]).toEqual({
      type: 'SOLID',
      color: { r: 1, g: 0, b: 0 },
    })
  })

  it('update_node forwards a parsed SOLID paint to the plugin (converted, not atom)', async () => {
    const result = await handleUpdateNode(
      { nodeId: '1:42', patch: { fills: ['#00FF00'] } },
      scoped,
    )
    const reply = JSON.parse(result.content[0].text) as {
      spec: { fills: { type: string; color: unknown }[] }
    }
    expect(reply.spec.fills[0]).toEqual({
      type: 'SOLID',
      color: { r: 0, g: 1, b: 0 },
    })
  })

  // 3a — warn-on-no-op (principle 10): a patched property that does not apply to the
  // target node type is reported in warnings[], not silently dropped. The mock
  // models an incompatible target via a nodeId prefixed `incompat:` (no
  // layoutMode capability) — mirroring the real plugin's `'layoutMode' in node`
  // guard which previously skipped silently.
  it('update_node warns when a patched property does not apply to the node type', async () => {
    const result = await handleUpdateNode(
      {
        nodeId: 'incompat:1',
        patch: {
          layout: {
            mode: 'V',
            gap: 8,
            pad: [0, 0, 0, 0],
            align: ['MIN', 'MIN'],
          },
        },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(result.content[0].text) as {
      warnings: string[]
    }
    expect(
      reply.warnings.some(w => w.includes('layout')),
    ).toBe(true)
  })

  // 3a-bis (B45) — update_node now APPLIES vectorPaths, so the node types that
  // carry no path data need the same warn-on-no-op every other patched field
  // gets. Without the row, geometry aimed at a SLICE would land nowhere and
  // report `warnings: []` — the silence B45 was filed for, moved one node type
  // sideways.
  it('update_node warns when path geometry is patched onto a node that carries none', async () => {
    const result = await handleUpdateNode(
      {
        nodeId: 'incompat:1',
        patch: {
          vectorPaths: [
            'path(NONZERO,"M 12 0 L 24 24 L 0 24 Z")',
          ],
        },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(result.content[0].text) as {
      warnings: string[]
    }
    expect(
      reply.warnings.some(w => w.includes('vectorPaths')),
    ).toBe(true)
  })

  // 3b — degrade consistency (principle 10): sizing/layoutPositioning on an incompatible
  // node must warn-and-continue (success), NOT throw → {error}. The mock keys
  // the incompatible target off the same `incompat:` prefix.
  it('update_node degrades (warns) on sizing for an incompatible node instead of erroring', async () => {
    const result = await handleUpdateNode(
      {
        nodeId: 'incompat:1',
        patch: { sizing: ['FILL', 'FILL'] },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(result.content[0].text) as {
      warnings: string[]
    }
    expect(
      reply.warnings.some(w => w.includes('sizing')),
    ).toBe(true)
  })

  // 3c — mock fidelity: the incompat warning includes `opacity` (in the real
  // plugin's capability list) and INTERPOLATES the actual node type rather than
  // hardcoding "SLICE" — the warning's type matches the reply's `type` field.
  it('update_node incompat warning covers opacity and interpolates the node type', async () => {
    const result = await handleUpdateNode(
      {
        nodeId: 'incompat:1',
        patch: { opacity: 0.5 },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(result.content[0].text) as {
      type: string
      warnings: string[]
    }
    const opacityWarning = reply.warnings.find(w =>
      w.includes('opacity'),
    )
    expect(opacityWarning).toBeDefined()
    // The warning interpolates the SAME node type the reply reports — proof the
    // type is interpolated, not a hardcoded "SLICE" string divorced from the
    // reply.
    expect(opacityWarning).toContain(
      'not supported on a ' + reply.type + ' node',
    )
  })

  // 3d — constraints warn-on-no-op (principle 10): patching constraints on a node that
  // lacks ConstraintMixin warns-and-continues (success), naming the field and
  // interpolating the actual node type — matching the opacity/layout path.
  it('update_node warns (not errors) when constraints are patched onto an incompatible node', async () => {
    const result = await handleUpdateNode(
      {
        nodeId: 'incompat:1',
        patch: { constraints: ['MIN', 'STRETCH'] },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(result.content[0].text) as {
      type: string
      warnings: string[]
    }
    const constraintsWarning = reply.warnings.find(w =>
      w.includes('constraints'),
    )
    expect(constraintsWarning).toBeDefined()
    expect(constraintsWarning).toContain(
      'not supported on a ' + reply.type + ' node',
    )
  })

  // 3d-bis — B27, the ROUND TRIP: write `stroke([0,0,1,0])`, read back
  // `stroke([0,0,1,0])`. The old writer collapsed the tuple to the top side,
  // which turned the commonest divider in table/list design into a weight-0,
  // invisible stroke.
  //
  // The assertion is deliberately on a LATER READ, not on the reply's echoed
  // spec: an echo proves only that the server sent the four sides, and a plugin
  // that applied none of them would echo exactly the same thing. The mock lands
  // the sides in its node state (applyStrokeState) and `get_node` reads them
  // back off it.
  it('a per-side stroke written by update_node reads back as the same tuple', async () => {
    const written = await handleUpdateNode(
      {
        nodeId: '1:42',
        patch: {
          strokes: ['#111827'],
          stroke: 'stroke([0,0,1,0])',
        },
      },
      scoped,
    )
    expect(written.content[0].text).not.toContain('Error:')
    expect(
      (
        JSON.parse(written.content[0].text) as {
          warnings?: string[]
        }
      ).warnings ?? [],
    ).toHaveLength(0)

    const read = await handleGetNode(
      { nodeId: '1:42', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    // `{align=INSIDE}` is the fixture node's own alignment, untouched by this
    // write — more evidence the read comes off the node rather than the patch.
    expect(spec.stroke).toBe(
      'stroke([0,0,1,0]){align=INSIDE}',
    )
  })

  // The other half of the same claim: a UNIFORM write reads back as the plain
  // number, so the tuple above is the reader describing the file rather than
  // the reader always emitting a tuple.
  it('a uniform stroke written by update_node reads back as the plain number', async () => {
    await handleUpdateNode(
      {
        nodeId: '1:42',
        patch: {
          strokes: ['#111827'],
          stroke: 'stroke(2)',
        },
      },
      scoped,
    )
    const read = await handleGetNode(
      { nodeId: '1:42', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    expect(spec.stroke).toBe('stroke(2){align=INSIDE}')
  })

  // 3d-ter — and the principle 10 half: a node type WITHOUT per-side support still
  // degrades to a warning, now raised where the node type is known.
  it('update_node warns when per-side stroke weights hit a node that cannot carry them', async () => {
    const result = await handleUpdateNode(
      {
        nodeId: 'incompat:1',
        patch: { stroke: 'stroke([0,0,1,0])' },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(result.content[0].text) as {
      type: string
      warnings: string[]
    }
    const strokeWarning = reply.warnings.find(w =>
      w.includes('per-side stroke weights'),
    )
    expect(strokeWarning).toBeDefined()
    expect(strokeWarning).toContain(
      'not supported on a ' + reply.type + ' node',
    )
  })

  // 3e — B6 (principle 10 honesty): update_node on the DOCUMENT node with a name patch
  // must warn-and-skip (not silently no-op). The document node's .name is
  // read-only in the plugin API; the setter silently does nothing, so the
  // honest behaviour is: push a warning and delete spec.name so the reply's
  // `name` field carries the OLD value (unchanged), not the requested one.
  // The mock models DOCUMENT nodes via a `doc:` nodeId prefix.
  it('update_node on the document node warns and does not rename (B6)', async () => {
    const result = await handleUpdateNode(
      {
        nodeId: 'doc:0:0',
        patch: { name: 'My New File Name' },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(result.content[0].text) as {
      type: string
      name: string
      warnings: string[]
    }
    // Must be reported as a DOCUMENT node.
    expect(reply.type).toBe('DOCUMENT')
    // The warning must name the reason.
    const nameWarning = reply.warnings.find(
      w => w.includes('name') && w.includes('document'),
    )
    expect(nameWarning).toBeDefined()
    // The reply must NOT echo back the requested new name — the file was NOT renamed.
    expect(reply.name).not.toBe('My New File Name')
  })

  // 4 — bind_variable PAINT degrade (success-with-warning, not error). A paint
  // field (fills/strokes) binds via setBoundVariableForPaint, so the degrade
  // message names THAT API — the field-aware mock mirrors the real plugin.
  it('bind_variable paint-field degrade names setBoundVariableForPaint (success-with-warning)', async () => {
    const result = await handleBindVariable(
      {
        nodeId: '1:42',
        variableId: 'degrade:var',
        field: 'fills',
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    expect(result.content[0].text).toContain(
      'setBoundVariableForPaint unavailable',
    )
  })

  // 4a — bind_variable SCALAR degrade. A scalar field (itemSpacing) binds via
  // setBoundVariable, so the degrade message names THAT API — proving the mock
  // is field-aware, not field-agnostic.
  it('bind_variable scalar-field degrade names setBoundVariable (success-with-warning)', async () => {
    const result = await handleBindVariable(
      {
        nodeId: '1:42',
        variableId: 'degrade:var',
        field: 'itemSpacing',
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const { text } = result.content[0]
    expect(text).toContain('setBoundVariable unavailable')
    expect(text).not.toContain('ForPaint')
  })

  // 4b — bind_variable SCALAR happy path: a genuinely-scalar field
  // (VariableBindableNodeField) binds with no warning — the proven-scalar
  // contract, which the all-paint tests never exercised.
  it('bind_variable binds a scalar field with no warning', async () => {
    const result = await handleBindVariable(
      {
        nodeId: '1:42',
        variableId: 'var:123',
        field: 'itemSpacing',
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(result.content[0].text) as {
      id: string
      warnings: string[]
    }
    expect(data.id).toBe('1:42')
    expect(data.warnings).toEqual([])
  })

  // 5 — bind_variable error vs success
  it('bind_variable error path surfaces an error (formatMutationResult catches plugin {error})', async () => {
    const result = await handleBindVariable(
      {
        nodeId: '1:42',
        variableId: 'err:missing',
        field: 'fills',
      },
      scoped,
    )
    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.error).toContain('Variable not found')
    expect(data.code).toBe('NODE_NOT_FOUND')
  })

  // 6 — bind_variable happy + read-back shows var()
  it('bind_variable happy path + read-back shows the var(...) wrapper atom', async () => {
    // get_variables → pick a variable id.
    const vars = await handleGetVariables({}, scoped)
    expect(vars.content[0].text).toContain('Brand/Primary')

    // bind (happy path — no err:/degrade: prefix).
    const bind = await handleBindVariable(
      {
        nodeId: '1:42',
        variableId: 'var:123',
        field: 'fills',
      },
      scoped,
    )
    expect(bind.content[0].text).not.toContain('Error:')

    // read-back: get_node shows the var(...) wrapper on the bound leaf
    // (the card fixture's fill carries boundVariables.color → var:123).
    const read = await handleGetNode(
      { nodeId: '1:42', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as {
      fills: string[]
    }
    expect(spec.fills[0]).toMatch(/^var\(/)
  })

  // ── M13 — bind_variable mode param (pure mode-set) ────────────────────────

  // 6a — mode-set happy path: the mode param is forwarded; no field binding.
  it('bind_variable mode-set happy path: pins a frame to a collection mode', async () => {
    const result = await handleBindVariable(
      {
        nodeId: '1:42',
        mode: { 'col:1': { modeId: 'm:1' } },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
  })

  // 6b — mode-set with modeName: the mock resolves modeName → modeId.
  it('bind_variable mode-set with modeName: resolves name to id (no warning on known name)', async () => {
    const result = await handleBindVariable(
      {
        nodeId: '1:42',
        mode: { 'col:1': { modeName: 'Light' } },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
  })

  // 6c — mode-set with clearMode: clears the collection pin (no warning).
  it('bind_variable mode-set clearMode: clears the explicit pin with no warning', async () => {
    const result = await handleBindVariable(
      {
        nodeId: '1:42',
        mode: { 'col:1': { clearMode: true } },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
  })

  // 6d — mode-set degrade: unknown modeName → warning (not error).
  it('bind_variable mode-set unknown modeName: degrade with warning (not error)', async () => {
    const result = await handleBindVariable(
      {
        nodeId: '1:42',
        mode: { 'col:1': { modeName: 'degrade:mode' } },
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    expect(result.content[0].text).toContain('degrade:mode')
  })

  // 6e — empty call (no variableId/field, no mode): INVALID_PARAM error.
  it('bind_variable with neither field+variableId nor mode returns INVALID_PARAM', async () => {
    const result = await handleBindVariable(
      { nodeId: '1:42' },
      scoped,
    )
    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.code).toBe('INVALID_PARAM')
  })

  // ── chunk B — core reads + single-node create + navigation ────────────────

  // 7 — create_node round-trip: server converts the atom fill → SOLID paint,
  // the mock echoes the CONVERTED spec back, proving the plugin only assigns.
  it('create_node round-trips: server parses the atom, plugin gets the converted paint', async () => {
    const result = await handleCreateNode(
      {
        spec: {
          type: 'RECTANGLE',
          name: 'Card BG',
          size: [320, 200],
          fills: ['#3B82F6'],
        },
        parentId: 'page:1',
      },
      scoped,
    )
    const reply = JSON.parse(result.content[0].text) as {
      id: string
      type: string
      name: string
      fills: { type: string; color: unknown }[]
      warnings: string[]
    }
    expect(reply.type).toBe('RECTANGLE')
    expect(reply.name).toBe('Card BG')
    expect(reply.id).toBeDefined()
    // The CONVERTED paint reached the plugin (atom string was parsed server-side;
    // the grammar rounds channels to 3 decimals).
    expect(reply.fills[0].type).toBe('SOLID')
    expect(reply.fills[0].color).toEqual({
      r: 0.231,
      g: 0.51,
      b: 0.965,
    })
  })

  // 8 — create_node with children warns (M2 single-node) and never recurses.
  it('create_node warns and does not recurse when children are present', async () => {
    const result = await handleCreateNode(
      {
        spec: {
          type: 'FRAME',
          name: 'Parent',
          children: [{ type: 'RECTANGLE' }],
        },
        parentId: 'page:1',
      },
      scoped,
    )
    expect(result.content[0].text).toContain('create_tree')
  })

  // 8a — create_node SLOT degrades to a FRAME placeholder WITH a warning (principle 10):
  // the agent asked for a SLOT, gets a FRAME, and is told. The mock mirrors the
  // real plugin: SLOT is created as a FRAME and a downgrade warning rides back.
  it('create_node SLOT degrades to a FRAME placeholder with a warning', async () => {
    const result = await handleCreateNode(
      {
        spec: { type: 'SLOT', name: 'Slot' },
        parentId: 'page:1',
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(result.content[0].text) as {
      type: string
      warnings: string[]
    }
    expect(reply.type).toBe('FRAME')
    expect(
      reply.warnings.some(w => w.includes('SLOT')),
    ).toBe(true)
  })

  // 9 — search with a server-side match (name glob) over the relay.
  it('search applies the name match server-side', async () => {
    const result = await handleSearch(
      { match: { name: 'Card' } },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: { name: string; type: string }[]
      truncated: boolean
    }
    expect(out.results).toHaveLength(1)
    expect(out.results[0].name).toBe('Card')
    expect(out.truncated).toBe(false)
  })

  // 10 — search with a match.type ARRAY (any-of) over the relay.
  it('search applies a match.type array (any-of) server-side', async () => {
    const result = await handleSearch(
      { match: { type: ['TEXT', 'INSTANCE'] } },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: { type: string }[]
    }
    // Title + Body (TEXT) + Action Button (INSTANCE) from the mock candidates.
    expect(out.results).toHaveLength(3)
    for (const r of out.results) {
      expect(['TEXT', 'INSTANCE']).toContain(r.type)
    }
  })

  // 11 — search pagination: a tight limit truncates and yields a resumable cursor.
  it('search paginates with limit + cursor across the relay', async () => {
    const page1 = await handleSearch({ limit: 2 }, scoped)
    const out1 = YAML.parse(page1.content[0].text) as {
      results: { id: string }[]
      truncated: boolean
      cursor: string
    }
    expect(out1.results).toHaveLength(2)
    expect(out1.truncated).toBe(true)
    expect(typeof out1.cursor).toBe('string')

    const page2 = await handleSearch(
      { limit: 2, cursor: out1.cursor },
      scoped,
    )
    const out2 = YAML.parse(page2.content[0].text) as {
      results: { id: string }[]
      truncated: boolean
    }
    expect(out2.results).toHaveLength(2)
    expect(out2.truncated).toBe(false)
    // Disjoint pages — no id repeats across the boundary.
    const ids1 = out1.results.map(r => r.id)
    const ids2 = out2.results.map(r => r.id)
    expect(ids1.some(id => ids2.includes(id))).toBe(false)
  })

  // 11a — search scope=node with an unresolvable id → {error} over the relay.
  it('search surfaces a plugin-side {error} for an unresolvable scope=node id', async () => {
    const result = await handleSearch(
      { scope: 'node', nodeId: 'nope:1' },
      scoped,
    )
    const { text } = result.content[0]
    const data = JSON.parse(text) as {
      error: string
      code: string
    }
    expect(data.error).toContain('Node not found: nope:1')
    expect(data.code).toBe('NODE_NOT_FOUND')
    expect(text).not.toContain('results: []')
  })

  // 11a-2 — I65: `scope:'page'` naming NO page scans the CURRENT page and
  // SAYS which one. It used to answer "Page not found: undefined" — the
  // missing id forwarded as it arrived and printed back as if the caller had
  // typed it. The neighbouring `inspect({pageId?})` already means the current
  // page, and two sibling reads meaning two different things by "this page" is
  // the principle 4 failure.
  it('search scope=page without a pageId scans the current page and names it (I65)', async () => {
    const result = await handleSearch(
      { scope: 'page' },
      scoped,
    )
    const { text } = result.content[0]
    const out = JSON.parse(text) as {
      results: { id: string }[]
      warnings?: string[]
    }
    expect(text).not.toContain('Page not found')
    expect(text).not.toContain('undefined')
    // The same tree the explicit current-page scan returns.
    expect(out.results).toHaveLength(4)
    const note = (out.warnings ?? []).find(w =>
      w.includes('scope "page" named no pageId'),
    )
    expect(note).toBeDefined()
    expect(note).toContain('0:1')

    // Control: a page the caller DID name is scanned with no note at all —
    // the fallback fires only when the tool had to choose.
    const named = await handleSearch(
      { scope: 'page', pageId: '0:1' },
      scoped,
    )
    const namedOut = JSON.parse(named.content[0].text) as {
      warnings?: string[]
    }
    expect(namedOut.warnings).toBeUndefined()
  })

  it('search still refuses a pageId that names nothing (I65 control)', async () => {
    const result = await handleSearch(
      { scope: 'page', pageId: 'nope:9' },
      scoped,
    )
    const data = JSON.parse(result.content[0].text) as {
      error: string
    }
    expect(data.error).toContain('Page not found: nope:9')
  })

  // 11b — B2: depth bounds the scan SCOPE across the relay. depth=0 keeps only
  // the page's level-0 node (Card); the default scans the whole subtree (4).
  it('search depth bounds the scan scope across the relay', async () => {
    const shallow = await handleSearch({ depth: 0 }, scoped)
    const outShallow = YAML.parse(
      shallow.content[0].text,
    ) as { results: { id: string }[] }
    expect(outShallow.results).toHaveLength(1)
    expect(outShallow.results[0].id).toBe('1:42')

    const full = await handleSearch({}, scoped)
    const outFull = YAML.parse(full.content[0].text) as {
      results: { id: string }[]
    }
    expect(outFull.results).toHaveLength(4)
  })

  // 11c — B3: a reverse-lookup match (instancesOf) drives conditional
  // collection in the plugin so the server can filter to the matching INSTANCE.
  it('search reverse-lookup instancesOf matches across the relay (B3)', async () => {
    const result = await handleSearch(
      { match: { instancesOf: 'Button' } },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: { id: string; type: string }[]
    }
    expect(out.results).toHaveLength(1)
    expect(out.results[0].id).toBe('1:45')
    expect(out.results[0].type).toBe('INSTANCE')
  })

  // 11d — B3: styleId / variableId reverse-lookups (matched against the
  // plugin-collected styleIds[]/variableIds[]).
  it('search reverse-lookup styleId / variableId match across the relay (B3)', async () => {
    const byStyle = await handleSearch(
      { match: { styleId: 'S:card-fill' } },
      scoped,
    )
    const outStyle = YAML.parse(
      byStyle.content[0].text,
    ) as { results: { id: string }[] }
    expect(outStyle.results.map(r => r.id)).toEqual([
      '1:42',
    ])

    const byVar = await handleSearch(
      { match: { variableId: 'V:brand' } },
      scoped,
    )
    const outVar = YAML.parse(byVar.content[0].text) as {
      results: { id: string }[]
    }
    expect(outVar.results.map(r => r.id)).toEqual(['1:45'])
  })

  // 11e — B4: fields:['characters'] projects a text-copy inventory across the
  // relay (TEXT → its content, non-text omitted).
  it('search projects characters (text inventory) across the relay (B4)', async () => {
    const result = await handleSearch(
      {
        fields: ['id', 'type', 'characters'],
        match: { type: ['TEXT', 'FRAME'] },
      },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: {
        id: string
        type: string
        characters?: string
      }[]
    }
    const title = out.results.find(r => r.id === '1:43')
    const card = out.results.find(r => r.id === '1:42')
    expect(title?.characters).toBe('Welcome back')
    // The FRAME has no characters projected.
    expect(card).toBeDefined()
    expect(card?.characters).toBeUndefined()
  })

  // 11f — B50: `search` honours the SAME `fields` vocabulary the fidelity
  // readers serve (D2). `fills` used to come back on no result at all, with no
  // warning, because the projection ran over the scan's cheap candidate row —
  // and a dropped field is indistinguishable from a negative result, so a
  // white-frame sweep came back clean on frames that were white.
  it('search projects fills / component across the relay (B50)', async () => {
    const byFill = await handleSearch(
      {
        fields: ['id', 'name', 'type', 'fills'],
        match: { type: ['FRAME'] },
      },
      scoped,
    )
    const outFill = YAML.parse(byFill.content[0].text) as {
      results: { id: string; fills?: string[] }[]
    }
    const card = outFill.results.find(r => r.id === '1:42')
    expect(card?.fills).toBeDefined()
    expect(typeof card?.fills?.[0]).toBe('string')

    // …and `component`, the field the dashboard fixture's id-join reads.
    const byComponent = await handleSearch(
      {
        fields: ['id', 'component'],
        match: { type: ['INSTANCE'] },
      },
      scoped,
    )
    const outComponent = YAML.parse(
      byComponent.content[0].text,
    ) as {
      results: { id: string; component?: { id?: string } }[]
    }
    const button = outComponent.results.find(
      r => r.id === '1:45',
    )
    expect(button?.component?.id).toBe('C:abc123')
  })

  // 11g — B50: `profile` is a field SET, so it projects like a `fields` list.
  it('search honours a profile preset across the relay (B50)', async () => {
    const result = await handleSearch(
      { profile: 'style', match: { type: ['FRAME'] } },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: {
        id: string
        fills?: string[]
        radius?: unknown
        layout?: unknown
      }[]
    }
    const card = out.results.find(r => r.id === '1:42')
    expect(card?.fills).toBeDefined()
    expect(card?.radius).toBeDefined()
    // …and only that concern: `layout` is not in the style preset.
    expect(card?.layout).toBeUndefined()
  })

  // 12 — get_nodes multi-id read → { results, errors } over the relay.
  it('get_nodes returns NodeSpec results over the relay', async () => {
    const result = await handleGetNodes(
      { nodeIds: ['1:42'], depth: 0 },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: { type: string; fills: string[] }[]
      errors: unknown[]
    }
    expect(out.results).toHaveLength(1)
    expect(out.results[0].type).toBe('FRAME')
    expect(typeof out.results[0].fills[0]).toBe('string')
    expect(out.errors).toHaveLength(0)
  })

  // 13 — selection round-trip: set_selection reports the count, get_selection reads.
  it('set_selection reports selectedCount and get_selection reads the list', async () => {
    const set = await handleSetSelection(
      { nodeIds: ['1:42', '1:43'] },
      scoped,
    )
    const setOut = JSON.parse(set.content[0].text) as {
      selectedCount: number
    }
    expect(setOut.selectedCount).toBe(2)

    const get = await handleGetSelection({}, scoped)
    const list = YAML.parse(get.content[0].text) as {
      id: string
      name: string
      type: string
    }[]
    expect(Array.isArray(list)).toBe(true)
    expect(list[0]).toHaveProperty('id')
    expect(list[0]).toHaveProperty('type')
  })

  // 13a — set_selection empty array is the CLEAR path: selectedCount:0.
  it('set_selection with an empty array clears (selectedCount:0)', async () => {
    const set = await handleSetSelection(
      { nodeIds: [] },
      scoped,
    )
    expect(set.content[0].text).not.toContain('Error:')
    const out = JSON.parse(set.content[0].text) as {
      selectedCount: number
    }
    expect(out.selectedCount).toBe(0)
  })

  // 13b — partial-skip (principle 10): an id that doesn't resolve is reported in
  // warnings[] and selectedCount diverges from the requested count, rather than
  // being a silent partial. The mock models resolution (an id prefixed
  // `missing:` does not resolve).
  it('set_selection surfaces unresolved ids as a warning (count diverges)', async () => {
    const set = await handleSetSelection(
      { nodeIds: ['1:42', 'missing:1'] },
      scoped,
    )
    expect(set.content[0].text).not.toContain('Error:')
    const out = JSON.parse(set.content[0].text) as {
      selectedCount: number
      warnings: string[]
    }
    expect(out.selectedCount).toBe(1)
    expect(
      out.warnings.some(w => w.includes('missing:1')),
    ).toBe(true)
  })

  // 13c — cross-page degrade (principle 10): a valid id that lives on another page must
  // degrade with a warning, NOT throw → {error}. The mock models a cross-page
  // id via an `xpage:` prefix.
  it('set_selection degrades (warns) on a cross-page id instead of erroring', async () => {
    const set = await handleSetSelection(
      { nodeIds: ['1:42', 'xpage:9'] },
      scoped,
    )
    expect(set.content[0].text).not.toContain('Error:')
    const out = JSON.parse(set.content[0].text) as {
      selectedCount: number
      warnings: string[]
    }
    expect(out.selectedCount).toBe(1)
    expect(
      out.warnings.some(
        w =>
          w.includes('xpage:9') &&
          w.toLowerCase().includes('page'),
      ),
    ).toBe(true)
  })

  // 14 — list_pages returns the Rule A document + page shape over the relay.
  it('list_pages returns { docName, results, truncated } over the relay', async () => {
    const result = await handleListPages({}, scoped)
    const out = YAML.parse(result.content[0].text) as {
      docName: string
      results: {
        id: string
        name: string
        isCurrent: boolean
        childCount: number
      }[]
      truncated: boolean
    }
    expect(out.docName).toBe('Slice Doc')
    expect(out.results.length).toBeGreaterThan(0)
    expect(out.results[0]).toHaveProperty('isCurrent')
    expect(out.truncated).toBe(false)
  })

  // ── chunk C — design-system + metadata reads ──────────────────────────────

  // 15 — get_styles renders each style VALUE to a view atom over the relay,
  // including the grid render path (gridToAtom).
  it('get_styles renders paint→hex, text→font and grid→columns atoms over the relay', async () => {
    const result = await handleGetStyles({}, scoped)
    const out = YAML.parse(result.content[0].text) as {
      results: { type: string; value: string }[]
      truncated: boolean
    }
    expect(out.truncated).toBe(false)
    const paint = out.results.find(r => r.type === 'paint')!
    expect(paint.value).toBe('#3B82F6')
    const text = out.results.find(r => r.type === 'text')!
    expect(text.value).toContain('Inter')
    // grid render path: gridToAtom emits a columns(...) atom.
    const grid = out.results.find(r => r.type === 'grid')!
    expect(grid.value).toContain('columns')
  })

  // 16 — get_variables: modes present, COLOR valuesByMode → hex, scopes/codeSyntax.
  it('get_variables surfaces modes + scopes/codeSyntax and renders COLOR to hex', async () => {
    const result = await handleGetVariables({}, scoped)
    const { text } = result.content[0]
    expect(text).toContain('modes')
    expect(text).toContain('#FF0000')
    expect(text).toContain('ALL_SCOPES')
    expect(text).toContain('--brand-primary')
  })

  // 16a — I70: the read hands back the vocabulary the write consumes. Over the
  // relay the mock reports `valuesByMode:{m1:…}` beside `modes:[{m1,'Light'}]`,
  // and the server re-keys it to `{Light:…}` — the exact shape
  // create_variables / update_variables take, so a read-modify-write needs no
  // hand-built modeId→name join.
  it('get_variables emits valuesByMode keyed by mode NAME (I70)', async () => {
    const result = await handleGetVariables({}, scoped)
    const out = JSON.parse(result.content[0].text) as {
      results: {
        modes: { modeId: string; name: string }[]
        variables: {
          valuesByMode: Record<string, unknown>
        }[]
      }[]
    }
    const values = out.results[0].variables[0].valuesByMode
    expect(Object.keys(values)).toEqual(['Light'])
    expect(values.Light).toBe('#FF0000')
    // The modes array still carries the id, so the id is never lost — it moves
    // to the one place it belongs.
    expect(out.results[0].modes[0].modeId).toBe('m1')
  })

  // 17 — get_components: a result carries variant axes + key over the relay.
  it('get_components carries variant axes and key over the relay', async () => {
    const result = await handleGetComponents({}, scoped)
    const out = YAML.parse(result.content[0].text) as {
      results: {
        name: string
        key: string
        variantAxes?: Record<string, string[]>
      }[]
    }
    const button = out.results.find(
      r => r.name === 'Button',
    )!
    expect(button.key).toBe('btn-key')
    expect(button.variantAxes).toEqual({
      Variant: ['Primary', 'Secondary'],
    })
  })

  // 17a — get_components is LOCAL-ONLY by default (the live timeout fix). The
  // plugin skips the O(document) all-instances remote-discovery scan unless
  // includeRemote is set, so the default reply carries NO remote components.
  it('get_components returns only local components by default (no remote scan)', async () => {
    const result = await handleGetComponents({}, scoped)
    const out = YAML.parse(result.content[0].text) as {
      results: { name: string }[]
      truncated: boolean
    }
    // The local Button is present; the remote "Icon" is NOT discovered.
    expect(out.results.some(r => r.name === 'Button')).toBe(
      true,
    )
    expect(out.results.some(r => r.name === 'Icon')).toBe(
      false,
    )
  })

  // 17a' — includeRemote:true opts into the remote-discovery scan; the library
  // components then appear over the relay.
  it('get_components adds remote components when includeRemote is true', async () => {
    const result = await handleGetComponents(
      { includeRemote: true },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: { name: string }[]
    }
    expect(out.results.some(r => r.name === 'Icon')).toBe(
      true,
    )
  })

  // 17a'' — get_components is bounded by principle 13: a tight limit truncates the
  // flattened list and yields a resumable cursor over the relay. With
  // includeRemote the reply carries Button (local) + Icon (remote) = 2 entries;
  // limit:1 pages them.
  it('get_components paginates with limit + cursor across the relay', async () => {
    const page1 = await handleGetComponents(
      { includeRemote: true, limit: 1 },
      scoped,
    )
    const out1 = YAML.parse(page1.content[0].text) as {
      results: { name: string }[]
      truncated: boolean
      cursor: string
    }
    expect(out1.results).toHaveLength(1)
    expect(out1.truncated).toBe(true)
    expect(typeof out1.cursor).toBe('string')

    const page2 = await handleGetComponents(
      {
        includeRemote: true,
        limit: 1,
        cursor: out1.cursor,
      },
      scoped,
    )
    const out2 = YAML.parse(page2.content[0].text) as {
      results: { name: string }[]
      truncated: boolean
      cursor?: string
    }
    expect(out2.results).toHaveLength(1)
    expect(out2.truncated).toBe(false)
    expect(out2).not.toHaveProperty('cursor')
    // The two pages together cover both the local + remote entries.
    const names = [
      ...out1.results.map(r => r.name),
      ...out2.results.map(r => r.name),
    ]
    expect(names).toContain('Button')
    expect(names).toContain('Icon')
  })

  // 17b — get_components degrades a malformed component set to a warning over
  // the relay: a ComponentSet with conflicting variants throws "Component set
  // for node has existing errors" during the plugin's per-set variant
  // projection. The plugin guards each set individually so that one bad set
  // degrades to a warnings[] entry — the good components still return, the read
  // is NOT an {error} and NOT a crash (Bug A + B; principle 10). Uses a dedicated mock on
  // its own channel configured with componentSetError so the live degrade reply
  // is exercised end-to-end over the real relay.
  it('get_components degrades a malformed set to a warning, good components still returned', async () => {
    const errChannel = 'e2e-slice-cserr-channel'
    const errFk = 'fk-slice-cserr'
    const errClient = createFigmaClient(RELAY_URL)
    const errPlugin = createMockPlugin({
      relayUrl: RELAY_URL,
      channel: errChannel,
      documentName: 'Slice Doc',
      pageName: 'Main',
      componentSetError: true,
      fileKey: errFk,
    })
    await errPlugin.start()
    await errClient.joinChannel(errChannel, errFk)
    const errScoped = errClient.forFile(errFk)
    try {
      const result = await handleGetComponents(
        {},
        errScoped,
      )
      const out = YAML.parse(result.content[0].text) as {
        results: { name: string }[]
        truncated: boolean
        warnings?: string[]
      }
      // Not surfaced as an {error}; the good components survived the bad set.
      // (The warning text embeds the throw reason, so "Error:" may appear inside
      // a warning — what must NOT happen is the whole read failing as an error.)
      expect(result.content[0].text).not.toContain(
        'Unexpected response from plugin',
      )
      expect(
        result.content[0].text.startsWith('Error:'),
      ).toBe(false)
      expect(
        out.results.some(r => r.name === 'Button'),
      ).toBe(true)
      expect(out.truncated).toBe(false)
      // The malformed set is named in a warning with the throw reason.
      expect(out.warnings).toBeDefined()
      expect(out.warnings!.join('\n')).toContain('Broken')
      expect(out.warnings!.join('\n')).toContain(
        'Component set for node has existing errors',
      )
    } finally {
      errPlugin.stop()
      errClient.disconnect()
    }
  })

  // 18 — list_fonts returns families grouped with styles over the relay.
  it('list_fonts returns families with styles over the relay', async () => {
    const result = await handleListFonts({}, scoped)
    const out = YAML.parse(result.content[0].text) as {
      results: { family: string; styles: string[] }[]
      truncated: boolean
    }
    expect(out.truncated).toBe(false)
    expect(out.results[0].family).toBe('Inter')
    expect(out.results[0].styles).toContain('Bold')
  })

  // 19 — export SVG returns MCP text content with the SVG markup over the relay.
  it('export SVG returns text content with <svg over the relay', async () => {
    const result = await handleExport(
      { nodeId: '1:42', format: 'SVG' },
      scoped,
    )
    const item = result.content[0] as {
      type: string
      text: string
    }
    expect(item.type).toBe('text')
    expect(item.text).toContain('<svg')
  })

  // ── chunk C — node-metadata & handoff reads/writes (e2e parity) ────────────

  // 20 — get_reactions returns the Rule-A shape with the node's reactions.
  it('get_reactions returns { results, truncated } over the relay', async () => {
    const result = await handleGetReactions(
      { nodeId: '1:42' },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: { trigger: { type: string } }[]
      truncated: boolean
    }
    expect(out.truncated).toBe(false)
    expect(out.results).toHaveLength(1)
    expect(out.results[0].trigger.type).toBe('ON_CLICK')
  })

  // 21 — get_plugin_data reads pluginData; namespace surfaces sharedPluginData.
  it('get_plugin_data reads pluginData and (with namespace) sharedPluginData over the relay', async () => {
    const own = await handleGetPluginData(
      { nodeId: '1:42' },
      scoped,
    )
    const ownOut = YAML.parse(own.content[0].text) as {
      pluginData: Record<string, string>
      sharedPluginData?: Record<string, string>
    }
    expect(ownOut.pluginData.foo).toBe('bar')
    // No namespace ⇒ no sharedPluginData surfaced.
    expect(ownOut.sharedPluginData).toBeUndefined()

    const shared = await handleGetPluginData(
      { nodeId: '1:42', namespace: 'ns' },
      scoped,
    )
    const sharedOut = YAML.parse(
      shared.content[0].text,
    ) as {
      sharedPluginData?: Record<string, string>
    }
    expect(sharedOut.sharedPluginData?.baz).toBe('qux')
  })

  // 21a — get_plugin_data on a missing node degrades to empty pluginData + a
  // 'Node not found' warning over the relay (principle 10), never a silent empty/error.
  it('get_plugin_data forwards a node-not-found warning over the relay', async () => {
    const result = await handleGetPluginData(
      { nodeId: 'degrade:gone' },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      pluginData: Record<string, string>
      warnings?: string[]
    }
    expect(result.content[0].text).not.toContain('Error')
    expect(out.pluginData).toEqual({})
    expect(out.warnings?.[0]).toContain(
      'Node not found: degrade:gone',
    )
  })

  // 22 — get_annotations returns the Rule-A handoff shape over the relay.
  it('get_annotations returns { results, truncated } over the relay', async () => {
    const result = await handleGetAnnotations(
      { nodeId: '1:42' },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: { label: string; categoryId: string }[]
      truncated: boolean
    }
    expect(out.truncated).toBe(false)
    expect(out.results[0].label).toBe('Check spacing')
  })

  // 22a — get_annotations on an unresolvable explicit nodeId degrades to an
  // empty result WITH a 'Node not found' warning (principle 10), never a silent empty.
  it('get_annotations surfaces a not-found warning for an unresolvable nodeId over the relay', async () => {
    const result = await handleGetAnnotations(
      { nodeId: 'degrade:gone' },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: unknown[]
      warnings?: string[]
    }
    expect(result.content[0].text).not.toContain('Error')
    expect(out.results).toHaveLength(0)
    expect(out.warnings?.[0]).toContain(
      'Node not found: degrade:gone',
    )
  })

  // 22b — a selection-based multi-read (NO explicit nodeId) tags each annotation
  // with its source nodeId so the flat result stays attributable /
  // round-trippable to the single-node set_annotations writer (principle 5). The real
  // plugin tags only on this no-explicit-id selection path — so the read passes
  // no nodeId, NOT a sentinel.
  it('get_annotations tags each annotation with its source nodeId on a selection-based multi-read (no explicit nodeId)', async () => {
    const result = await handleGetAnnotations({}, scoped)
    const out = YAML.parse(result.content[0].text) as {
      results: { label: string; nodeId: string }[]
    }
    expect(out.results).toHaveLength(2)
    expect(out.results[0].nodeId).toBe('1:42')
    expect(out.results[1].nodeId).toBe('1:45')
  })

  // 22c — an EXPLICIT nodeId read returns BARE annotations (no nodeId tag),
  // confirming the mock tags on the selection path only, mirroring the plugin.
  it('get_annotations returns bare annotations (no nodeId tag) for an explicit nodeId', async () => {
    const result = await handleGetAnnotations(
      { nodeId: '1:42' },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      results: { label: string; nodeId?: string }[]
    }
    expect(out.results).toHaveLength(1)
    expect(out.results[0].nodeId).toBeUndefined()
  })

  // 23 — set_annotations happy path reports success (no error) over the relay.
  it('set_annotations happy path reports success over the relay', async () => {
    const result = await handleSetAnnotations(
      {
        nodeId: '1:42',
        annotations: [{ label: 'Review', categoryId: 'c' }],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error')
  })

  // 24 — multi-selection inspect (M2 chunk F): with a ≥2-node selection and no
  // args, inspect() returns a SELECTION forest containing every selected node;
  // a tight budget over the whole forest produces a receipt of real cut ids.
  it('inspect() with no args returns a forest of the current multi-selection over the relay', async () => {
    // Swap the shared plugin for one whose selection holds TWO real nodes.
    plugin!.stop()
    plugin = createMockPlugin({
      relayUrl: RELAY_URL,
      channel: TEST_CHANNEL,
      documentName: 'Slice Doc',
      pageName: 'Main',
      fileKey: FK,
      selection: [
        {
          id: '1:42',
          name: 'Card',
          type: 'FRAME',
          absoluteBoundingBox: {
            x: 0,
            y: 0,
            width: 320,
            height: 200,
          },
          children: [
            {
              id: '1:43',
              name: 'Title',
              type: 'TEXT',
              absoluteBoundingBox: {
                x: 0,
                y: 0,
                width: 288,
                height: 24,
              },
              characters: 'Card Title',
              style: {
                fontFamily: 'Inter',
                fontStyle: 'Bold',
                fontSize: 18,
              },
              children: [],
            },
          ],
        },
        {
          id: '2:10',
          name: 'Banner',
          type: 'FRAME',
          absoluteBoundingBox: {
            x: 0,
            y: 0,
            width: 600,
            height: 120,
          },
          children: [
            {
              id: '2:11',
              name: 'Logo',
              type: 'RECTANGLE',
              absoluteBoundingBox: {
                x: 0,
                y: 0,
                width: 40,
                height: 40,
              },
              children: [],
            },
          ],
        },
      ],
    })
    await plugin.start()
    await client.joinChannel(TEST_CHANNEL, FK)
    scoped = client.forFile(FK)

    // No nodeId/pageId → inspect the current selection. depth=-1 keeps the
    // whole forest so we can assert both selected nodes are present.
    const result = await handleInspect(
      { depth: -1 },
      scoped,
    )
    const out = YAML.parse(result.content[0].text) as {
      view: {
        type: string
        children: { id: string; name: string }[]
      }
      truncated: { id: string; childCount: number }[]
    }
    expect(out.view.type).toBe('SELECTION')
    const ids = out.view.children.map(c => c.id)
    expect(ids).toContain('1:42')
    expect(ids).toContain('2:10')

    // A tight budget over the whole forest must cut something, and every
    // receipt id must be a real, drillable node id.
    const budget = 70
    const tight = await handleInspect({ budget }, scoped)
    const tightOut = YAML.parse(tight.content[0].text) as {
      view: { type: string }
      truncated: { id: string; childCount: number }[]
    }
    expect(tightOut.view.type).toBe('SELECTION')
    // The forest view is HARD-bounded by the budget across the whole selection.
    expect(
      estimateTokens(tightOut.view as never),
    ).toBeLessThanOrEqual(budget)
    expect(tightOut.truncated.length).toBeGreaterThan(0)
    for (const entry of tightOut.truncated) {
      expect(typeof entry.id).toBe('string')
      expect(entry.id.length).toBeGreaterThan(0)
    }
  })

  // ── chunk C — design-system AUTHORING (writes over the relay) ──────────────

  // 25 — create_variables: collection + modes + COLOR valuesByMode parsed from
  // hex reaches the plugin as {r,g,b,a}; FLOAT passes through.
  it('create_variables forwards modes + COLOR (parsed from hex) over the relay', async () => {
    const result = await handleCreateVariables(
      {
        collection: 'Brand',
        modes: ['Light', 'Dark'],
        variables: [
          {
            name: 'Brand/Primary',
            type: 'COLOR',
            valuesByMode: {
              Light: '#FF0000',
              Dark: '#000000',
            },
          },
          {
            name: 'radius/md',
            type: 'FLOAT',
            valuesByMode: { Light: 8 },
          },
        ],
      },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      collectionId: string
      modes: { name: string }[]
      variables: { id: string; name: string }[]
      echo: {
        type: string
        valuesByMode: Record<string, unknown>
      }[]
    }
    expect(out.collectionId).toBe('col:new')
    expect(out.modes.map(m => m.name)).toEqual([
      'Light',
      'Dark',
    ])
    expect(out.variables[0].name).toBe('Brand/Primary')
    // The COLOR hex was parsed server-side to {r,g,b,a} before the plugin saw it.
    expect(out.echo[0].valuesByMode.Light).toEqual({
      r: 1,
      g: 0,
      b: 0,
      a: 1,
    })
    // FLOAT passed through unparsed.
    expect(out.echo[1].valuesByMode.Light).toBe(8)
  })

  // 25a — create_variables: aliases / scopes / codeSyntax / hiddenFromPublishing
  // reach the plugin's shared per-variable apply path on create (E1 parity with
  // update_variables).
  it('create_variables forwards aliases/scopes/codeSyntax/hiddenFromPublishing over the relay (E1)', async () => {
    const result = await handleCreateVariables(
      {
        collection: 'Brand',
        modes: ['Light'],
        variables: [
          {
            name: 'Brand/Primary',
            type: 'COLOR',
            valuesByMode: { Light: '#FF0000' },
            aliases: { Light: 'var:target' },
            scopes: ['ALL_SCOPES'],
            codeSyntax: { WEB: '--brand-primary' },
            hiddenFromPublishing: true,
          },
        ],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const out = JSON.parse(result.content[0].text) as {
      echo: {
        aliases?: Record<string, string>
        scopes?: string[]
        codeSyntax?: Record<string, string>
        hiddenFromPublishing?: boolean
      }[]
    }
    const v = out.echo[0]
    expect(v.aliases).toEqual({ Light: 'var:target' })
    expect(v.scopes).toEqual(['ALL_SCOPES'])
    expect(v.codeSyntax).toEqual({ WEB: '--brand-primary' })
    expect(v.hiddenFromPublishing).toBe(true)
  })

  // 25b — create_variables: an alias-target-not-found degrades through the shared
  // per-variable apply path (warn on success, never {error}) — E1 + principle 10.
  it('create_variables alias-target-not-found degrades (E1 + principle 10)', async () => {
    const result = await handleCreateVariables(
      {
        collection: 'Brand',
        variables: [
          {
            name: 'Brand/Primary',
            type: 'COLOR',
            valuesByMode: { 'Mode 1': '#FF0000' },
            aliases: { 'Mode 1': 'missing:nope' },
          },
        ],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    expect(result.content[0].text).toContain(
      'alias target not found',
    )
  })

  // 25c — I63: a collection NAME the file already carries EXTENDS that
  // collection rather than forking a same-named duplicate, and the reply says
  // which of the two it did. The mock models the real plugin's resolution
  // (variable-collection-target.ts): `existing` is one collection, `forked` is
  // two, and `existing` already holds `held/token`.
  it('create_variables EXTENDS an existing collection and says so (I63)', async () => {
    const result = await handleCreateVariables(
      {
        collection: 'existing',
        variables: [
          {
            name: 'sem/accent',
            type: 'COLOR',
            valuesByMode: { Light: '#FF0000' },
          },
        ],
      },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      collectionId: string
      warnings: string[]
      variables: { name: string }[]
    }
    // The SAME collection, not a second one.
    expect(out.collectionId).toBe('col:existing')
    expect(out.variables[0].name).toBe('sem/accent')
    expect(
      out.warnings.some(w =>
        w.includes('existing collection "existing"'),
      ),
    ).toBe(true)
  })

  it('create_variables skips a variable name the target collection already holds (I63)', async () => {
    const result = await handleCreateVariables(
      {
        collection: 'existing',
        variables: [
          {
            name: 'held/token',
            type: 'COLOR',
            valuesByMode: { Light: '#FF0000' },
          },
        ],
      },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      variables: { name: string }[]
      warnings: string[]
    }
    expect(out.variables).toHaveLength(0)
    expect(
      out.warnings.some(w =>
        w.includes('update_variables'),
      ),
    ).toBe(true)
  })

  it('create_variables REFUSES a collection name several collections carry (I63)', async () => {
    const result = await handleCreateVariables(
      {
        collection: 'forked',
        variables: [
          {
            name: 'sem/accent',
            type: 'COLOR',
            valuesByMode: { Light: '#FF0000' },
          },
        ],
      },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      error?: string
    }
    expect(out.error).toContain('collectionId')
  })

  it('create_variables reports an unknown collectionId, never falling back (I63)', async () => {
    const result = await handleCreateVariables(
      {
        collectionId: 'col:404',
        variables: [
          {
            name: 'sem/accent',
            type: 'COLOR',
            valuesByMode: { Light: '#FF0000' },
          },
        ],
      },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      error?: string
    }
    expect(out.error).toContain('col:404')
  })

  // 26 — update_variables: addMode + a COLOR value edit, parsed from hex.
  it('update_variables forwards addModes + a parsed COLOR value edit over the relay', async () => {
    const result = await handleUpdateVariables(
      {
        collectionId: 'col:1',
        addModes: ['Dark'],
        variables: [
          {
            id: 'var:1',
            valuesByMode: { Default: '#00FF00' },
          },
        ],
      },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      collectionId: string
      echo: {
        addModes: string[]
        variables: {
          id: string
          valuesByMode: Record<string, unknown>
        }[]
      }
    }
    expect(out.collectionId).toBe('col:1')
    expect(out.echo.addModes).toEqual(['Dark'])
    // COLOR value edit parsed server-side.
    expect(
      out.echo.variables[0].valuesByMode.Default,
    ).toEqual({ r: 0, g: 1, b: 0, a: 1 })
  })

  // 27 — update_variables degrade path reports success-with-warning (principle 10).
  it('update_variables degrade path reports success-with-warning over the relay', async () => {
    const result = await handleUpdateVariables(
      { collectionId: 'degrade:col', addModes: ['X'] },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    expect(result.content[0].text).toContain(
      'addMode unavailable',
    )
  })

  // 27a1 — update_variables: a renameMode FAILURE (e.g. a duplicate / invalid
  // target name) degrades to a warning-on-success, never a throw → whole-call
  // {error} (principle 10). The mock keys this off a renameModes entry whose `from` is
  // prefixed `degrade:`.
  it('update_variables renameMode failure degrades to success-with-warning over the relay', async () => {
    const result = await handleUpdateVariables(
      {
        collectionId: 'col:1',
        renameModes: [
          { from: 'degrade:Light', to: 'Dark' },
        ],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    expect(result.content[0].text).toContain(
      'renameMode failed',
    )
  })

  // 27a — update_variables: a setValueForMode REJECTION (e.g. a type-incompatible
  // value reaching a COLOR variable) degrades to a warning-on-success, never a
  // throw / never {error} (principle 10). The mock keys this off a variable id prefixed
  // `degrade:` on an otherwise-happy collection.
  it('update_variables setValueForMode failure degrades to success-with-warning over the relay', async () => {
    const result = await handleUpdateVariables(
      {
        collectionId: 'col:1',
        variables: [
          {
            id: 'degrade:var',
            valuesByMode: { Default: '#00FF00' },
          },
        ],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    expect(result.content[0].text).toContain(
      'setValueForMode failed',
    )
  })

  // 27b — create_variables: a per-variable create / setValueForMode failure
  // degrades the batch (warning), and the rest of the batch continues — never a
  // throw, never {error}. The mock keys the failing variable off a name prefixed
  // `degrade:`.
  it('create_variables per-variable failure degrades while the batch continues over the relay', async () => {
    const result = await handleCreateVariables(
      {
        collection: 'Brand',
        variables: [
          {
            name: 'degrade:Bad',
            type: 'COLOR',
            valuesByMode: { Mode1: '#FF0000' },
          },
          {
            name: 'Good',
            type: 'COLOR',
            valuesByMode: { Mode1: '#000000' },
          },
        ],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const out = JSON.parse(result.content[0].text) as {
      variables: { name: string }[]
      warnings: string[]
    }
    // The good variable still made it into the batch.
    expect(out.variables.map(v => v.name)).toContain('Good')
    // The bad one degraded to a warning, not a throw / not {error}.
    expect(
      out.warnings.some(w => w.includes('degrade:Bad')),
    ).toBe(true)
  })

  // 27c — create_variables: a collection-level factory failure is a genuine
  // failure (nothing to return) and surfaces as {error}, NOT a degrade. The mock
  // keys this off a collection name prefixed `err:`.
  it('create_variables collection-factory failure surfaces as an error over the relay', async () => {
    const result = await handleCreateVariables(
      { collection: 'err:Brand', variables: [] },
      scoped,
    )
    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.error).toContain('createVariableCollection')
    expect(data.code).toBe('PLUGIN_ERROR')
  })

  // 27d — create_variables: when renameMode is feature-detected ABSENT, the
  // default mode can't be renamed — principle 10 requires a warning (not a silent no-op
  // that then orphans every value keyed to the requested mode). The mock keys
  // renameMode-unavailable off a collection name prefixed `norename:`.
  it('create_variables warns when renameMode is unavailable (default mode not renamed)', async () => {
    const result = await handleCreateVariables(
      {
        collection: 'norename:Brand',
        modes: ['Light'],
        variables: [],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const out = JSON.parse(result.content[0].text) as {
      warnings: string[]
    }
    expect(
      out.warnings.some(w => w.includes('renameMode')),
    ).toBe(true)
  })

  // 27e — delete_variables: partial success over the relay — one valid collection
  // id + one bogus id → one result + one error; kind='collection' on success.
  it('delete_variables partial success: one found + one not-found over the relay', async () => {
    const result = await handleDeleteVariables(
      { collections: ['col:1', 'err:missing'] },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      results: { id: string; kind: string }[]
      errors: { id: string; error: string }[]
    }
    expect(out.results).toHaveLength(1)
    expect(out.results[0].id).toBe('col:1')
    expect(out.results[0].kind).toBe('collection')
    expect(out.errors).toHaveLength(1)
    expect(out.errors[0].id).toBe('err:missing')
  })

  // 27f — delete_variables: mix variables + collections with partial success.
  it('delete_variables partial success: variables + collections mixed over the relay', async () => {
    const result = await handleDeleteVariables(
      {
        variables: ['var:1', 'err:gone'],
        collections: ['col:2'],
      },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      results: { id: string; kind: string }[]
      errors: { id: string; error: string }[]
    }
    // col:2 comes first (collections processed first in mock), then var:1
    const resultIds = out.results.map(r => r.id)
    expect(resultIds).toContain('col:2')
    expect(resultIds).toContain('var:1')
    expect(out.errors).toHaveLength(1)
    expect(out.errors[0].id).toBe('err:gone')
  })

  // 27g — delete_styles: id-addressed partial success over the relay.
  it('delete_styles partial success: id-resolve found + id-resolve not-found', async () => {
    const result = await handleDeleteStyles(
      { styles: [{ id: 'S:1' }, { id: 'err:missing' }] },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      results: { id: string; index: number }[]
      errors: { index: number; error: string }[]
    }
    expect(out.results).toHaveLength(1)
    expect(out.results[0].id).toBe('S:1')
    expect(out.results[0].index).toBe(0)
    expect(out.errors).toHaveLength(1)
    expect(out.errors[0].index).toBe(1)
  })

  // 27h — delete_styles: name+type addressed partial success over the relay.
  it('delete_styles partial success: name+type resolve + not-found in mixed batch', async () => {
    const result = await handleDeleteStyles(
      {
        styles: [
          { name: 'Brand/Primary', type: 'paint' },
          { name: 'err:gone', type: 'text' },
        ],
      },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      results: { id: string; index: number }[]
      errors: { index: number; error: string }[]
    }
    expect(out.results).toHaveLength(1)
    expect(out.results[0].index).toBe(0)
    expect(out.errors).toHaveLength(1)
    expect(out.errors[0].index).toBe(1)
  })

  // 28 — create_styles: a paint atom is parsed server-side to a SOLID Paint
  // before the plugin creates the style (array-create, partial-success envelope).
  it('create_styles parses a paint atom to a SOLID Paint over the relay', async () => {
    const result = await handleCreateStyles(
      {
        styles: [
          {
            type: 'paint',
            name: 'Brand/Primary',
            value: '#3B82F6',
          },
        ],
      },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      results: {
        id: string
        type: string
        index: number
        echo: { type: string; color: unknown }
      }[]
      errors: unknown[]
    }
    expect(out.errors).toEqual([])
    expect(out.results).toHaveLength(1)
    expect(out.results[0].type).toBe('paint')
    expect(out.results[0].index).toBe(0)
    // The atom was parsed to a Figma Paint before the plugin saw it.
    expect(out.results[0].echo.type).toBe('SOLID')
    expect(out.results[0].echo.color).toEqual({
      r: 0.231,
      g: 0.51,
      b: 0.965,
    })
  })

  // 29 — create_styles: multiple atoms parsed + created in one batch over the
  // relay; partial success keeps each entry's index.
  it('create_styles parses a font atom to a FontName over the relay (batch)', async () => {
    const result = await handleCreateStyles(
      {
        styles: [
          {
            type: 'paint',
            name: 'Brand/Primary',
            value: '#3B82F6',
          },
          {
            type: 'text',
            name: 'Heading/H1',
            value: 'font(Inter,Bold,32,{lh=40})',
          },
        ],
      },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      results: {
        type: string
        index: number
        echo: {
          family?: string
          size?: number
          lineHeight?: { value: number; unit: string }
        }
      }[]
      errors: unknown[]
    }
    expect(out.errors).toEqual([])
    const text = out.results.find(r => r.type === 'text')!
    expect(text.index).toBe(1)
    expect(text.echo.family).toBe('Inter')
    expect(text.echo.size).toBe(32)
    expect(text.echo.lineHeight).toEqual({
      value: 40,
      unit: 'PIXELS',
    })
  })

  // 29a — update_styles partial write: newName/description commit, then the
  // value branch (loadFontAsync for a TEXT style) throws for an unavailable
  // font. With the array envelope this becomes THAT entry's {index,error}
  // (naming that newName/description WERE applied) — an honest partial write,
  // never a silent no-op, and it does not abort other entries. Tool-level
  // success (no top-level "Error:"). The mock keys the font-load failure off an
  // id prefixed `fontfail:`.
  it('update_styles reports the failed entry in errors[] when the value branch fails (partial write)', async () => {
    const result = await handleUpdateStyles(
      {
        styles: [
          {
            id: 'fontfail:S',
            newName: 'Heading/H1',
            value: 'font(Nonexistent,Bold,32)',
          },
        ],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const out = JSON.parse(result.content[0].text) as {
      results: unknown[]
      errors: { index: number; error: string }[]
    }
    expect(out.results).toEqual([])
    expect(out.errors[0].index).toBe(0)
    expect(out.errors[0].error.toLowerCase()).toContain(
      'font',
    )
    expect(out.errors[0].error.toLowerCase()).toContain(
      'newname/description were updated',
    )
  })

  // 30 — apply_style happy path reports success (no error) over the relay.
  it('apply_style reports success over the relay', async () => {
    const result = await handleApplyStyle(
      { nodeId: '1:42', styleId: 'S:1', field: 'fill' },
      scoped,
    )
    const out = JSON.parse(result.content[0].text) as {
      id: string
      warnings: string[]
    }
    expect(out.id).toBe('1:42')
    expect(out.warnings).toEqual([])
  })

  // 31 — apply_style degrade path reports success-with-warning (principle 10).
  it('apply_style degrade path reports success-with-warning over the relay', async () => {
    const result = await handleApplyStyle(
      {
        nodeId: 'degrade:node',
        styleId: 'S:1',
        field: 'text',
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    expect(result.content[0].text).toContain('not applied')
  })

  // 31a — apply_style with a NON-EXISTENT styleId is a GENUINE failure → {error}
  // (principle 10 boundary: a missing style is not a degrade). The mock models this via a
  // styleId prefixed `missing:`.
  it('apply_style surfaces a non-existent styleId as an error (not a swallowed warning)', async () => {
    const result = await handleApplyStyle(
      {
        nodeId: '1:42',
        styleId: 'missing:S',
        field: 'fill',
      },
      scoped,
    )
    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.error).toContain('Style not found')
    expect(data.code).toBe('NODE_NOT_FOUND')
  })

  // 31b — apply_style with a WRONG-CATEGORY style (e.g. a PAINT style applied
  // via field:'text') is a genuine invalid → {error}, not a warning. Modeled via
  // a styleId prefixed `wrongcat:`.
  it('apply_style surfaces a wrong-category style as an error', async () => {
    const result = await handleApplyStyle(
      {
        nodeId: '1:42',
        styleId: 'wrongcat:S',
        field: 'text',
      },
      scoped,
    )
    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.error.toLowerCase()).toContain('category')
    expect(data.code).toBe('PLUGIN_ERROR')
  })
})
