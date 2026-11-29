// e2e-components.test.ts — M3 chunk B components & instances tools over the REAL
// relay with the mock plugin (headless, CI). Same startRelay + createMockPlugin +
// createFigmaClient pattern as the other integration suites, so no Figma is
// needed. Asserts on the mock echo of the CONVERTED params (Figma objects, not
// atom strings) and on the principle 10 degrade paths (warnings on success, never error).
//
// Covers:
//   - create_component PROMOTE-ONLY from a node id (sourceNodeId echoed; the
//     build-from-spec overload was removed per spec).
//   - combine_variants → COMPONENT_SET (+ handler <2 guard).
//   - set_instance setProperties round-trip.
//   - swap_component principle 10 degrade (warning on success).
//   - update_component add property + expose degrade (warning on success).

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
  handleCreateComponent,
  handleUpdateComponent,
  handleCombineVariants,
  handleSwapComponent,
  handleSetInstance,
} from '@figma-agent-bridge/server/tools/components'
import { handleGetNode } from '@figma-agent-bridge/server/tools/read'
import { createMockPlugin } from '../mocks/mock-plugin'

const TEST_PORT = 3104
const RELAY_URL = `ws://localhost:${TEST_PORT}`
const TEST_CHANNEL = 'e2e-components-test'
const FK = 'fk-components'

describe('M3 components tools e2e (mock plugin over real relay)', () => {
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
      documentName: 'Components Doc',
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

  it('create_component PROMOTE-ONLY from a node id (sourceNodeId echoed; key set)', async () => {
    const result = await handleCreateComponent(
      { nodeId: '1:5', name: 'Promoted' },
      scoped,
    )
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.type).toBe('COMPONENT')
    expect(data.key).toBeDefined()
    expect(data.id).toBeDefined()
    expect(data.sourceNodeId).toBe('1:5')
  })

  it('combine_variants produces a COMPONENT_SET and returns its key (C1)', async () => {
    const result = await handleCombineVariants(
      { componentIds: ['c:1', 'c:2'] },
      scoped,
    )
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.type).toBe('COMPONENT_SET')
    expect(data.variantAxes).toBeDefined()
    expect(data.id).toBeDefined()
    // C1: the set's key is returned (read/write symmetry).
    expect(data.key).toBeDefined()
  })

  // C1: the multi-axis variant-name warning surfaces on SUCCESS — source names
  // lacking the "Property=Value" axis convention (modeled by `noaxis:` ids).
  it('combine_variants warns when names do not form a clean axis set (C1)', async () => {
    const result = await handleCombineVariants(
      {
        componentIds: ['noaxis:c1', 'noaxis:c2'],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.type).toBe('COMPONENT_SET')
    const warnings = data.warnings as string[]
    expect(warnings.length).toBe(1)
    expect(warnings[0]).toContain('clean axis set')
  })

  it('combine_variants reports dropped invalid ids as a warning (honest partial success)', async () => {
    // 3 ids, 1 invalid (`bad:`): the 2 valid ones still combine AND the drop is
    // named in warnings — never silently swallowed.
    const result = await handleCombineVariants(
      { componentIds: ['c:1', 'bad:9', 'c:2'] },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.type).toBe('COMPONENT_SET')
    const warnings = data.warnings as string[]
    expect(warnings.length).toBe(1)
    expect(warnings[0]).toContain('bad:9')
  })

  it('combine_variants warns when the requested parent cannot bear children (silent fallback fixed)', async () => {
    // A `nogood:` parent can't contain the variant set; the plugin falls back
    // to the first component's parent but must REPORT that, not swallow it.
    const result = await handleCombineVariants(
      {
        componentIds: ['c:1', 'c:2'],
        parentId: 'nogood:p',
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.type).toBe('COMPONENT_SET')
    const warnings = data.warnings as string[]
    expect(warnings.length).toBe(1)
    expect(warnings[0]).toContain('nogood:p')
  })

  it('combine_variants guards <2 in the handler (no command sent)', async () => {
    const result = await handleCombineVariants(
      { componentIds: ['c:1'] },
      scoped,
    )
    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.error).toContain('at least 2')
    expect(data.code).toBe('INVALID_PARAM')
  })

  // The genuine plugin-side {error} boundary: the handler's raw-length <2 guard
  // PASSES 2 ids, but the plugin drops the invalid `bad:` id leaving 1 survivor
  // → {error:'Need at least 2 components'}. Distinct from the handler guard
  // above (which never sends the command).
  it('combine_variants surfaces a plugin {error} when dropping invalids leaves <2 survivors', async () => {
    const result = await handleCombineVariants(
      { componentIds: ['c:1', 'bad:9'] },
      scoped,
    )
    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.error).toContain('at least 2')
    // I88 — and it names WHICH id and WHAT it is. The count alone sent an
    // operator to re-count an array that was never wrong.
    expect(data.error).toContain('bad:9')
    expect(data.error).toContain('not a COMPONENT')
  })

  it('set_instance echo is SPLIT into the read-twin shape (C3 / principle 5)', async () => {
    const result = await handleSetInstance(
      {
        instanceId: 'i:1',
        properties: { Size: 'Large', Disabled: true },
      },
      scoped,
    )
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.id).toBe('i:1')
    // The plugin (mock) echoes the RAW Figma NESTED componentProperties; the
    // SERVER splits it into the SAME { variantProperties, componentProperties }
    // shape get_node emits — VARIANT → variantProperties (flat string),
    // BOOLEAN/TEXT → componentProperties (raw value). Exact READ-twin round-trip.
    expect(data.variantProperties).toEqual({
      Size: 'Large',
    })
    expect(data.componentProperties).toEqual({
      Disabled: true,
    })
    expect(Array.isArray(data.warnings)).toBe(true)
    expect((data.warnings as unknown[]).length).toBe(0)
  })

  // #11: a friendly property NAME ("Label") resolves to the EXACT key
  // setProperties needs ("Label#1:0"); the resolved key is what gets written
  // and echoed back (no warnings). The server's read-twin split keys by the raw
  // Figma key, so the resolved "Label#1:0" key surfaces verbatim — proving the
  // friendly name was upgraded to the exact key before setProperties.
  it('set_instance resolves a friendly property name to its exact key', async () => {
    const result = await handleSetInstance(
      { instanceId: 'i:1', properties: { Label: 'Hi' } },
      scoped,
    )
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    // String value → VARIANT bucket in the mock's type inference; the KEY is the
    // resolved exact key "Label#1:0", NOT the friendly "Label" that was passed.
    expect(data.variantProperties).toEqual({
      'Label#1:0': 'Hi',
    })
    expect((data.warnings as unknown[]).length).toBe(0)
  })

  // #11: an unknown property name warns and is skipped (no setProperties write).
  it('set_instance warns and skips an unknown property name', async () => {
    const result = await handleSetInstance(
      { instanceId: 'i:1', properties: { Ghost: 'x' } },
      scoped,
    )
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    const warnings = data.warnings as string[]
    expect(
      warnings.some(w =>
        w.includes("no component property named 'Ghost'"),
      ),
    ).toBe(true)
  })

  // Principle 10: a pure-read set_instance call (no properties, no overrides) mutates
  // nothing — it must WARN rather than return a silent no-op success that an
  // agent reads as a successful write.
  it('set_instance warns on a no-op call (no properties, no overrides)', async () => {
    const result = await handleSetInstance(
      { instanceId: 'i:1' },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    const warnings = data.warnings as string[]
    expect(
      warnings.some(
        w =>
          w.toLowerCase().includes('nothing') ||
          w.toLowerCase().includes('no properties'),
      ),
    ).toBe(true)
  })

  it('swap_component degrades (principle 10) — warning on success, reports the ORIGINAL main', async () => {
    // A genuinely-failed swap leaves the instance on its ORIGINAL main: the
    // real plugin re-reads getMainComponentAsync() (the original), so the mock
    // must echo the original main, NOT the requested target ('c:9').
    const result = await handleSwapComponent(
      { instanceId: 'degrade:i9', mainComponentId: 'c:9' },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    const warnings = data.warnings as string[]
    expect(warnings.length).toBe(1)
    expect(warnings[0]).toContain('swapComponent failed')
    expect(data.mainComponent).not.toBe('c:9')
    expect(data.mainComponent).toBe('orig:i9')
  })

  it('swap_component happy path reports the requested TARGET main', async () => {
    const result = await handleSwapComponent(
      { instanceId: 'i:1', mainComponentId: 'c:7' },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.mainComponent).toBe('c:7')
    expect((data.warnings as unknown[]).length).toBe(0)
  })

  // C2: remote-by-key. The plugin imports the component via
  // importComponentByKeyAsync, then swaps to the imported main.
  it('swap_component REMOTE-by-key imports then swaps', async () => {
    const result = await handleSwapComponent(
      { instanceId: 'i:1', key: 'remote-btn-key' },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.mainComponent).toBe(
      'imported:remote-btn-key',
    )
    expect((data.warnings as unknown[]).length).toBe(0)
  })

  // C2 + principle 10: a FAILED importComponentByKeyAsync degrades — warning on success,
  // NEVER {error}.
  it('swap_component REMOTE-by-key degrades (principle 10) when the import fails', async () => {
    const result = await handleSwapComponent(
      { instanceId: 'i:1', key: 'importfail:nope' },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.mainComponent).toBeNull()
    const warnings = data.warnings as string[]
    expect(warnings.length).toBe(1)
    expect(warnings[0]).toContain(
      'importComponentByKeyAsync failed',
    )
  })

  // C2: LOCAL wins when BOTH a local id and a key are given.
  it('swap_component prefers LOCAL mainComponentId when both are given', async () => {
    const result = await handleSwapComponent(
      {
        instanceId: 'i:1',
        mainComponentId: 'c:local',
        key: 'remote-key',
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.mainComponent).toBe('c:local')
  })

  it('update_component adds a property and degrades on expose (principle 10)', async () => {
    const result = await handleUpdateComponent(
      {
        componentId: 'c:1',
        add: [
          {
            name: 'Label',
            type: 'TEXT',
            defaultValue: 'Hi',
          },
        ],
        expose: ['i:nested'],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(data.id).toBe('c:1')
    // The catalogue return key is `properties` — an ARRAY of
    // {id,name,type,defaultValue,variantOptions?}. Each entry's `id` is the
    // CANONICAL property id (e.g. "Label#1:0") agents need for later
    // setProperties, so it carries the added id WITHIN the shape (no separate
    // `added` array).
    const properties = data.properties as {
      id: string
      name: string
      type: string
      defaultValue: string | boolean
    }[]
    expect(Array.isArray(properties)).toBe(true)
    const label = properties.find(p => p.name === 'Label')!
    expect(label).toBeDefined()
    expect(label.id).toContain('Label#')
    expect(label.type).toBe('TEXT')
    // B3: 2 warnings now: the expose degrade + the unbound-property warning
    // (no targetNodeId given for Label). The unbound warning is the principle 10 fix
    // that turns the silent trap into an honest signal.
    const warnings = data.warnings as string[]
    expect(warnings.length).toBe(2)
    expect(
      warnings.some(w =>
        w.includes('exposeNestedInstances'),
      ),
    ).toBe(true)
    expect(warnings.some(w => w.includes('unbound'))).toBe(
      true,
    )
  })

  // ─── M22a: removal, and every refusal spoken ───────────────────────────────
  //
  // The repro: a Top bar's `Show date` BOOLEAN was orphaned when its bound node
  // was deleted with the old Actions frame. `update_component` answered ok,
  // warnings [], property list unchanged. The UI can remove a property; the
  // surface could not, and said nothing about it.

  const propsOfReply = (
    text: string,
  ): { id: string; name: string }[] =>
    (
      JSON.parse(text) as {
        properties: { id: string; name: string }[]
      }
    ).properties

  const warningsOfReply = (text: string): string[] =>
    (JSON.parse(text) as { warnings?: string[] })
      .warnings ?? []

  it('M22a: add → remove → enumerate leaves the property gone', async () => {
    const added = await handleUpdateComponent(
      {
        componentId: 'c:m22a',
        add: [
          {
            name: 'Show date',
            type: 'BOOLEAN',
            defaultValue: true,
            targetNodeId: '2:5',
          },
          {
            name: 'Label',
            type: 'TEXT',
            defaultValue: 'Hi',
            targetNodeId: '2:6',
          },
        ],
      },
      scoped,
    )
    expect(
      propsOfReply(added.content[0].text).map(p => p.name),
    ).toEqual(['Show date', 'Label'])

    const removed = await handleUpdateComponent(
      {
        componentId: 'c:m22a',
        delete: ['Show date#1:0'],
      },
      scoped,
    )
    // The enumeration IS the reply — no second read needed.
    expect(
      propsOfReply(removed.content[0].text).map(
        p => p.name,
      ),
    ).toEqual(['Label'])
    expect(
      warningsOfReply(removed.content[0].text),
    ).toEqual([])
  })

  it('M22a: removal takes the bare NAME the reply showed', async () => {
    await handleUpdateComponent(
      {
        componentId: 'c:m22a-bare',
        add: [
          {
            name: 'Show date',
            type: 'BOOLEAN',
            defaultValue: true,
            targetNodeId: '2:5',
          },
        ],
      },
      scoped,
    )
    // `properties[].name` is "Show date"; the definitions are keyed
    // "Show date#1:0". Refusing the name the agent just read would be
    // technically true and practically useless.
    const removed = await handleUpdateComponent(
      { componentId: 'c:m22a-bare', delete: ['Show date'] },
      scoped,
    )
    expect(propsOfReply(removed.content[0].text)).toEqual(
      [],
    )
  })

  it('M22a: an unknown property is REFUSED by name, never silently ok', async () => {
    await handleUpdateComponent(
      {
        componentId: 'c:m22a-unknown',
        add: [
          {
            name: 'Label',
            type: 'TEXT',
            defaultValue: 'Hi',
            targetNodeId: '2:6',
          },
        ],
      },
      scoped,
    )
    const removed = await handleUpdateComponent(
      {
        componentId: 'c:m22a-unknown',
        delete: ['Show week'],
      },
      scoped,
    )
    const warnings = warningsOfReply(
      removed.content[0].text,
    )
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('Show week')
    // …and it says what the component DOES have, so the next call can land.
    expect(warnings[0]).toContain('Label#1:0')
    // Nothing was removed on the strength of a name that matched nothing.
    expect(
      propsOfReply(removed.content[0].text),
    ).toHaveLength(1)
  })

  it('M22a: a removal Figma refuses is reported, not reported as done', async () => {
    // `lockedprops:` models Figma keeping the property (SLOT properties and a
    // set's variant properties are the known cases). The plugin re-reads the
    // definitions after the call precisely so this cannot pass as ok.
    await handleUpdateComponent(
      {
        componentId: 'lockedprops:c:1',
        add: [
          {
            name: 'Plot area',
            type: 'SLOT',
            defaultValue: '',
            targetNodeId: '2:7',
          },
        ],
      },
      scoped,
    )
    const removed = await handleUpdateComponent(
      {
        componentId: 'lockedprops:c:1',
        delete: ['Plot area'],
      },
      scoped,
    )
    const warnings = warningsOfReply(
      removed.content[0].text,
    )
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('Plot area#1:0')
    expect(warnings[0]).toContain('still defined')
    // The reply's property list agrees with the warning.
    expect(
      propsOfReply(removed.content[0].text).map(
        p => p.name,
      ),
    ).toEqual(['Plot area'])
  })

  // B3: the unbound-targetNodeId warning surfaces on SUCCESS when targetNodeId
  // is absent, turning the old silent trap into an honest principle 10 warning.
  it('B3: add without targetNodeId emits honest unbound warning (principle 10)', async () => {
    const result = await handleUpdateComponent(
      {
        componentId: 'c:1',
        add: [
          {
            name: 'Label',
            type: 'TEXT',
            defaultValue: 'Hi',
          },
        ],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    const warnings = data.warnings as string[]
    expect(warnings.length).toBeGreaterThanOrEqual(1)
    expect(
      warnings.some(
        w =>
          w.includes('unbound') &&
          w.includes('set_instance will be inert'),
      ),
    ).toBe(true)
  })

  // B3: add WITH targetNodeId+field does NOT emit the unbound warning.
  it('B3: add with targetNodeId+field does not emit the unbound warning', async () => {
    const result = await handleUpdateComponent(
      {
        componentId: 'c:1',
        add: [
          {
            name: 'Label',
            type: 'TEXT',
            defaultValue: 'Hi',
            targetNodeId: '2:5',
            field: 'characters',
          },
        ],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const data = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    const warnings = data.warnings as string[]
    expect(warnings.some(w => w.includes('unbound'))).toBe(
      false,
    )
  })

  // ── B30: a slot entry carries a spec ───────────────────────────────────────
  //
  // Every assertion below is on a LATER READ of the slot, never on the reply's
  // echo: an echo proves only that the server sent the spec, and a plugin that
  // applied none of it would echo exactly the same thing. The mock creates the
  // slot node (born 100×100 FIXED, opaque white, no auto-layout — as Figma
  // does), applies the converted payload to it, and `get_node` serves the
  // result.

  it('B30: an object slot entry lands its layout, size and sizing on the created slot', async () => {
    const written = await handleUpdateComponent(
      {
        componentId: 'c:1',
        slots: [
          {
            name: 'Content',
            layout: {
              mode: 'V',
              gap: 8,
              pad: [16, 16, 16, 16],
            },
            size: [320, 200],
            sizing: ['FILL', 'HUG'],
          },
        ],
      },
      scoped,
    )
    expect(written.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(
      written.content[0].text,
    ) as Record<string, unknown>
    expect(reply.slotsCreated).toEqual(['Content'])
    expect(reply.warnings).toEqual([])

    const read = await handleGetNode(
      { nodeId: 'slot:Content', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    expect(spec.name).toBe('Content')
    expect(spec.type).toBe('SLOT')
    expect(spec.layout).toEqual({
      mode: 'V',
      gap: 8,
      pad: [16, 16, 16, 16],
    })
    expect(spec.size).toEqual([320, 200])
    expect(spec.sizing).toEqual(['FILL', 'HUG'])
  })

  it('B30: `fills: []` clears the white fill a fresh slot is born with', async () => {
    // The reason the object form exists: a created slot is opaque #FFFFFF, so
    // without this an agent needs a second call just to make it see-through.
    await handleUpdateComponent(
      {
        componentId: 'c:1',
        slots: [{ name: 'Clear', fills: [] }],
      },
      scoped,
    )
    const read = await handleGetNode(
      { nodeId: 'slot:Clear', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    expect(spec.fills).toBeUndefined()
  })

  it('B30: the white fill is what a bare-string slot keeps (the counter-case)', async () => {
    // Same read, opposite write — proof the case above reflects the file and
    // not a reader that never emits fills for a SLOT.
    await handleUpdateComponent(
      { componentId: 'c:1', slots: ['Plain'] },
      scoped,
    )
    const read = await handleGetNode(
      { nodeId: 'slot:Plain', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    expect(spec.fills).toEqual(['#FFFFFF'])
    // …and a bare name is exactly `{name}`: the created slot takes the
    // creation layout default (B29) and keeps Figma's own born size, so what
    // an entry still has to say is the fill.
    expect(spec.layout).toEqual({ mode: 'V', gap: 0 })
    expect(spec.sizing).toEqual(['FIXED', 'FIXED'])
  })

  it('B30: a slot fill atom is parsed server-side and lands as a paint', async () => {
    await handleUpdateComponent(
      {
        componentId: 'c:1',
        slots: [{ name: 'Tinted', fills: ['#141B2E'] }],
      },
      scoped,
    )
    const read = await handleGetNode(
      { nodeId: 'slot:Tinted', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    expect(spec.fills).toEqual(['#141B2E'])
  })

  it('B30 (principle 10): a failing field warns while the slot is still created and named', async () => {
    // `noautolayout:` models a component that is not an auto-layout frame:
    // Figma refuses FILL on its direct child. The slot must survive that —
    // created, named, and carrying every field that DID apply.
    const result = await handleUpdateComponent(
      {
        componentId: 'noautolayout:c:2',
        slots: [
          {
            name: 'Degraded',
            layout: { mode: 'H', gap: 4 },
            sizing: ['FILL', 'FILL'],
          },
        ],
      },
      scoped,
    )
    const reply = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    // Not `not.toContain('Error:')` here: the degrade warning QUOTES Figma's
    // own thrown Error, so the reply legitimately carries that substring. The
    // envelope is what must not be an error.
    expect(reply.error).toBeUndefined()
    expect(reply.slotsCreated).toEqual(['Degraded'])
    expect(reply.slotsSkipped).toEqual([])
    const warnings = reply.warnings as string[]
    expect(warnings.some(w => w.includes('sizing'))).toBe(
      true,
    )

    const read = await handleGetNode(
      { nodeId: 'slot:Degraded', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    expect(spec.name).toBe('Degraded')
    // The field that failed kept the born value; the ones that worked landed.
    expect(spec.sizing).toEqual(['FIXED', 'FIXED'])
    expect(spec.layout).toEqual({ mode: 'H', gap: 4 })
  })

  it('B29: a slot that states a size keeps it, and says nothing about it', async () => {
    // The pinned `sizing:['FIXED','FIXED']` the creation default adds must not
    // read as a caller asking for something the parent refuses: Figma refuses
    // FILL on a child of a non-auto-layout parent, not FIXED. A warning here
    // would be the surface apologising for its own default.
    const result = await handleUpdateComponent(
      {
        componentId: 'noautolayout:c:2',
        slots: [{ name: 'Sized', size: [320, 480] }],
      },
      scoped,
    )
    const reply = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(reply.error).toBeUndefined()
    expect(reply.slotsCreated).toEqual(['Sized'])
    expect(reply.warnings).toEqual([])

    const read = await handleGetNode(
      { nodeId: 'slot:Sized', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    expect(spec.size).toEqual([320, 480])
    expect(spec.sizing).toEqual(['FIXED', 'FIXED'])
    expect(spec.layout).toEqual({ mode: 'V', gap: 0 })
  })

  it('B30 (principle 10): each degrade names ITS slot — two failing the same way are told apart', async () => {
    // Unattributed, these are two byte-identical strings and the agent cannot
    // tell which slot to fix. The spec promises attribution by name; this is
    // what holds the plugin to it.
    const result = await handleUpdateComponent(
      {
        componentId: 'noautolayout:c:2',
        slots: [
          { name: 'Header', sizing: ['FILL', 'HUG'] },
          { name: 'Footer', sizing: ['FILL', 'HUG'] },
        ],
      },
      scoped,
    )
    const reply = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(reply.error).toBeUndefined()
    expect(reply.slotsCreated).toEqual(['Header', 'Footer'])
    const warnings = reply.warnings as string[]
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toContain('slot "Header"')
    expect(warnings[1]).toContain('slot "Footer"')
    expect(new Set(warnings).size).toBe(2)
  })

  it('B30 (principle 10): a field the SLOT cannot carry warns instead of silently no-opping', async () => {
    // `text` is a real NodeSpec field, but applyTextProperties only runs for a
    // TEXT node, so on a slot the whole struct would vanish without a word.
    // That silence is what hides the headline feature failing on a node type
    // that cannot take it.
    //
    // B36 moved the drop to the WRITE FACE, which is why the sentence below is
    // now the server's rather than the plugin's: the struct has to go before
    // the bindings are collected, or the binding it carried outlives it and
    // lands on a field the agent never named. The wording is identical either
    // way — one drop reads the same however the write learned about it.
    const result = await handleUpdateComponent(
      {
        componentId: 'c:1',
        slots: [
          {
            name: 'Texty',
            fills: [],
            text: {
              content: 'Hello',
              font: 'font(Inter,Regular,16)',
            },
          },
        ],
      },
      scoped,
    )
    const reply = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(reply.error).toBeUndefined()
    expect(reply.slotsCreated).toEqual(['Texty'])
    const warnings = reply.warnings as string[]
    expect(warnings).toEqual([
      'slot "Texty": text ignored — not supported on a SLOT node',
    ])
    // …and the fields that DO apply were unaffected by the one that did not.
    const read = await handleGetNode(
      { nodeId: 'slot:Texty', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    expect(spec.fills).toBeUndefined()
    expect(spec.text).toBeUndefined()
  })

  it('B37 (principle 10): a slot entry that states children or a type is told neither lands', async () => {
    // Live: this exact entry created the slot WITH its layout and reported
    // `slotsCreated:['Extra']`, `warnings: []`. Both keys are real patch
    // fields, so the unknown-key guard passes them, and the converter emits
    // neither — the two silences met in the middle.
    const result = await handleUpdateComponent(
      {
        componentId: 'c:1',
        slots: [
          {
            name: 'Extra',
            type: 'FRAME',
            layout: { mode: 'H', gap: 8 },
            children: [
              { type: 'TEXT', text: { content: 'Hi' } },
            ],
          },
        ],
      } as never,
      scoped,
    )
    const reply = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(reply.error).toBeUndefined()
    expect(reply.slotsCreated).toEqual(['Extra'])
    const warnings = reply.warnings as string[]
    expect(warnings).toHaveLength(2)
    for (const w of warnings) {
      expect(w).toContain('slot "Extra"')
    }
    expect(warnings[0]).toContain('children ignored')
    expect(warnings[1]).toContain('type ignored')
    // The field the slot CAN take still landed — a reported loss is not a
    // failed call.
    const read = await handleGetNode(
      { nodeId: 'slot:Extra', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    expect(spec.layout).toMatchObject({ mode: 'H', gap: 8 })
    expect(spec.children).toBeUndefined()
  })

  it('B30 (I39): an inline var() wrapper on a slot fill binds through the same mechanism', async () => {
    const result = await handleUpdateComponent(
      {
        componentId: 'c:1',
        slots: [
          {
            name: 'Bound',
            fills: ['var(surface/card-bg)#141B2E'],
          },
        ],
      },
      scoped,
    )
    const reply = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    // A resolvable name binds silently…
    expect(reply.warnings).toEqual([])
    const read = await handleGetNode(
      { nodeId: 'slot:Bound', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    // …and silence is not the evidence: the read emits the WRAPPER back, which
    // it can only do if the binding actually landed on the paint. The literal
    // rides along, so a read-modify-write re-binds the same name (I39).
    expect(spec.fills).toEqual([
      'var(surface/card-bg)#141B2E',
    ])
  })

  it('B30 (I39/principle 10): an unresolvable var() name degrades to a warning, literal applied', async () => {
    const result = await handleUpdateComponent(
      {
        componentId: 'c:1',
        slots: [
          {
            name: 'Unbound',
            fills: ['var(nope/missing)#141B2E'],
          },
        ],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    const warnings = reply.warnings as string[]
    expect(
      warnings.some(w =>
        w.includes('no variable with that name'),
      ),
    ).toBe(true)
    expect(reply.slotsCreated).toEqual(['Unbound'])
    const read = await handleGetNode(
      { nodeId: 'slot:Unbound', depth: 0 },
      scoped,
    )
    const spec = YAML.parse(read.content[0].text) as Record<
      string,
      unknown
    >
    expect(spec.fills).toEqual(['#141B2E'])
  })

  it('B30 (principle 10): createSlot unavailable still skips every entry, spec or not', async () => {
    const result = await handleUpdateComponent(
      {
        componentId: 'noslot:c:3',
        slots: ['Bare', { name: 'Specced', fills: [] }],
      },
      scoped,
    )
    expect(result.content[0].text).not.toContain('Error:')
    const reply = JSON.parse(
      result.content[0].text,
    ) as Record<string, unknown>
    expect(reply.slotsCreated).toEqual([])
    expect(reply.slotsSkipped).toEqual(['Bare', 'Specced'])
    expect((reply.warnings as string[])[0]).toContain(
      'createSlot unavailable',
    )
  })

  // Genuine principle 10 {error} boundary #1: an unresolvable componentId is a not-found
  // error (distinct from a degrade) — surfaced as {error,code}, not a warning.
  it('update_component surfaces a {error} when the component is not found', async () => {
    const result = await handleUpdateComponent(
      { componentId: 'err:gone' },
      scoped,
    )
    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.error).toContain('Component not found')
    expect(data.code).toBe('NODE_NOT_FOUND')
  })

  // Genuine principle 10 {error} boundary #2: a node that resolves but is NOT a component
  // / component set is an invalid-target error, not a degrade.
  it('update_component surfaces a {error} when the node is not a component', async () => {
    const result = await handleUpdateComponent(
      { componentId: 'notcomp:1' },
      scoped,
    )
    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.error).toContain('not a component')
  })
})
