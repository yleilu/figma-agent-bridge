import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'bun:test'
import type { Server } from 'bun'
import {
  COMMANDS,
  APP_VERSION,
  BUILD_ID,
  buildSkew,
} from '@figma-agent-bridge/shared'
import type { FigmaClient } from '@figma-agent-bridge/server/figma-client'
import {
  startRelay,
  stopRelay,
} from '@figma-agent-bridge/relay/relay'
import {
  handleConnect,
  handleStatus,
} from '@figma-agent-bridge/server/tools/session'

const TEST_PORT = 3096
const HTTP_URL = `http://localhost:${TEST_PORT}`
const WS_URL = `ws://localhost:${TEST_PORT}`

const connectRaw = (): Promise<WebSocket> =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL)
    ws.onopen = () => resolve(ws)
    ws.onerror = () =>
      reject(new Error('Connection failed'))
  })

const waitForMessage = (ws: WebSocket): Promise<unknown> =>
  new Promise(resolve => {
    ws.onmessage = event => {
      resolve(JSON.parse(event.data as string))
    }
  })

const closeWs = (ws: WebSocket): Promise<void> =>
  new Promise(resolve => {
    ws.onclose = () => resolve()
    ws.close()
  })

// Helper: join a channel and send a matching register (simulates a real plugin)
const joinAndRegister = async (
  ws: WebSocket,
  channel: string,
): Promise<void> => {
  ws.send(JSON.stringify({ type: 'join', channel }))
  await waitForMessage(ws)
  ws.send(
    JSON.stringify({
      type: 'register',
      channel,
      fileName: null,
      version: APP_VERSION,
    }),
  )
  await Bun.sleep(30)
}

describe('handleConnect', () => {
  it('returns success with channel', async () => {
    const mockClient: FigmaClient = {
      joinChannel: () => Promise.resolve('joined test-ch'),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => true,
    }

    const result = await handleConnect(
      { channel: 'test-ch' },
      mockClient,
    )

    expect(result.content).toHaveLength(1)
    expect(result.content[0].type).toBe('text')
    expect(result.content[0].text).toContain('test-ch')
  })

  it('returns a typed envelope when joinChannel throws (explicit channel)', async () => {
    const mockClient: FigmaClient = {
      joinChannel: () =>
        Promise.reject(new Error('Not connected')),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => true,
    }

    const result = await handleConnect(
      { channel: 'test-ch' },
      mockClient,
    )

    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.error).toBe('Not connected')
    expect(data.code).toBe('DISCONNECTED')
  })
})

describe('handleConnect auto-discovery', () => {
  let server: Server<{ id: string }>

  beforeEach(() => {
    server = startRelay(TEST_PORT)
  })

  afterEach(() => {
    stopRelay(server)
  })

  it('does NOT auto-join a sole channel — asks (principle 3)', async () => {
    const ws = await connectRaw()

    await joinAndRegister(ws, 'auto-ch')

    const calls: string[] = []
    const mockClient: FigmaClient = {
      joinChannel: ch => {
        calls.push(ch)
        return Promise.resolve(`joined ${ch}`)
      },
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => true,
    }

    const result = await handleConnect(
      {},
      mockClient,
      HTTP_URL,
      TEST_PORT,
    )

    expect(result.content[0].text).toContain('auto-ch')
    expect(calls).toEqual([])

    await closeWs(ws)
  })

  it('returns channel list when multiple channels', async () => {
    const ws1 = await connectRaw()
    await joinAndRegister(ws1, 'multi-1')

    const ws2 = await connectRaw()
    await joinAndRegister(ws2, 'multi-2')

    const mockClient: FigmaClient = {
      joinChannel: () => Promise.resolve(''),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => false,
    }

    const result = await handleConnect(
      {},
      mockClient,
      HTTP_URL,
      TEST_PORT,
    )

    expect(result.content[0].text).toContain(
      'No target file specified',
    )
    expect(result.content[0].text).toContain('multi-1')
    expect(result.content[0].text).toContain('multi-2')

    await closeWs(ws1)
    await closeWs(ws2)
  })

  it('returns error when no channels', async () => {
    const mockClient: FigmaClient = {
      joinChannel: () => Promise.resolve(''),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => false,
    }

    const result = await handleConnect(
      {},
      mockClient,
      HTTP_URL,
      TEST_PORT,
    )

    expect(result.content[0].text).toContain(
      'No Figma plugins connected',
    )
  })

  it('a version-skewed explicit channel is refused as INCOMPATIBLE', async () => {
    const ws = await connectRaw()
    ws.send(
      JSON.stringify({ type: 'join', channel: 'skew-ch' }),
    )
    await waitForMessage(ws)
    ws.send(
      JSON.stringify({
        type: 'register',
        channel: 'skew-ch',
        fileName: null,
        version: '0.0.1',
      }),
    )
    await Bun.sleep(30)

    const mockClient: FigmaClient = {
      joinChannel: () => Promise.resolve('joined skew-ch'),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => true,
      notifyMismatch: () => undefined,
    } as unknown as FigmaClient

    const result = await handleConnect(
      { channel: 'skew-ch' },
      mockClient,
      HTTP_URL,
      TEST_PORT,
    )

    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.code).toBe('INCOMPATIBLE')
    expect(data.error).toContain('0.0.1')

    await closeWs(ws)
  })

  it('a version-skewed resolved target is refused as INCOMPATIBLE', async () => {
    const ws = await connectRaw()
    ws.send(
      JSON.stringify({
        type: 'join',
        channel: 'skew-target-ch',
      }),
    )
    await waitForMessage(ws)
    ws.send(
      JSON.stringify({
        type: 'register',
        channel: 'skew-target-ch',
        fileName: 'Skewed Doc',
        version: '0.0.1',
      }),
    )
    await Bun.sleep(30)

    const mockClient: FigmaClient = {
      joinChannel: () =>
        Promise.resolve('joined skew-target-ch'),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => true,
      notifyMismatch: () => undefined,
    } as unknown as FigmaClient

    const result = await handleConnect(
      { fileName: 'Skewed Doc' },
      mockClient,
      HTTP_URL,
      TEST_PORT,
    )

    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.code).toBe('INCOMPATIBLE')
    expect(data.error).toContain('0.0.1')

    await closeWs(ws)
  })

  it('returns a typed envelope when joinChannel throws (resolved target)', async () => {
    const ws = await connectRaw()
    ws.send(
      JSON.stringify({
        type: 'join',
        channel: 'resolve-throw-ch',
      }),
    )
    await waitForMessage(ws)
    ws.send(
      JSON.stringify({
        type: 'register',
        channel: 'resolve-throw-ch',
        fileName: 'test-file',
        version: APP_VERSION,
      }),
    )
    await Bun.sleep(30)

    const mockClient: FigmaClient = {
      joinChannel: () =>
        Promise.reject(new Error('Not connected')),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => true,
    } as unknown as FigmaClient

    const result = await handleConnect(
      { fileName: 'test-file' },
      mockClient,
      HTTP_URL,
      TEST_PORT,
    )

    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.error).toBe('Not connected')
    expect(data.code).toBe('DISCONNECTED')

    await closeWs(ws)
  })

  it('explicit channel bypasses discovery', async () => {
    const calls: string[] = []
    const mockClient: FigmaClient = {
      joinChannel: ch => {
        calls.push(ch)
        return Promise.resolve(`joined ${ch}`)
      },
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => true,
    }

    const result = await handleConnect(
      { channel: 'explicit-ch' },
      mockClient,
      HTTP_URL,
      TEST_PORT,
    )

    expect(result.content[0].text).toContain('explicit-ch')
    expect(calls).toEqual(['explicit-ch'])
  })
})

describe('handleStatus', () => {
  // Regression guard (e09fedc): the skew message was computed from
  // `mine?.version`, but `mine` is undefined whenever the registry lookup
  // MISSED — no relayHttpUrl, relay unreachable, entry unpublished. That is
  // not "the plugin reported no version" (which protocolMismatch correctly
  // treats as a skew on connect); it means we observed nothing. Reporting it
  // as incompatible told the user to reinstall a plugin that is answering the
  // live read in the same call.
  it('does not invent a version skew when the registry lookup misses', async () => {
    const mockClient = {
      joinChannel: () => Promise.resolve(''),
      sendCommand: () =>
        Promise.resolve({
          currentPage: { id: '0:1', name: 'Page 1' },
          selection: [],
        }),
      disconnect: () => undefined,
      isConnected: () => true,
      joinedFiles: () => ['FK-1'],
      channelFor: () => 'file-FK-1',
    } as unknown as FigmaClient

    // No relayHttpUrl → discoverChannels never runs → infos stays empty.
    const result = await handleStatus(mockClient)
    const { text } = result.content[0]
    const data = JSON.parse(text)
    const entry = (data.joined ?? data)[0] ?? data

    expect(text).not.toContain('incompatible')
    expect(text).not.toContain('reinstall')
    // The live read still landed — this is a healthy plugin, not a silent one.
    expect(JSON.stringify(entry)).toContain('Page 1')
  })

  // B75 — "this server has joined nothing" is NOT "no Figma file is open", and
  // the two used to answer with the same word: the bare string `disconnected`,
  // returned before the registry was ever asked. That is every session's FIRST
  // call. The relay held a live channel, connect({fileKey}) then succeeded
  // instantly, and figma-connection maps a disconnected answer to "close and
  // reopen the plugin / restart the relay" — all of it wrong, and all of it
  // disruptive. Hit twice in one round, once by a naive operator who burned
  // three status calls before finding connect.
  const unjoined = (): FigmaClient =>
    ({
      joinChannel: () => Promise.resolve(''),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => false,
      joinedFiles: () => [],
      channelFor: () => null,
    }) as unknown as FigmaClient

  it('answers the connected SHAPE when no file is joined, not a bare word', async () => {
    const out = JSON.parse(
      (await handleStatus(unjoined())).content[0].text,
    ) as { connected: boolean; available: unknown[] }
    expect(out.connected).toBe(false)
    expect(out.available).toEqual([])
  })

  it('still asks the registry, and hands back what it holds', async () => {
    const relay = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          JSON.stringify([
            {
              channel: 'ch-live',
              fileKey: 'fk-live',
              fileName: 'Dashboard',
              connectedAt: 1,
            },
          ]),
        ),
    })
    try {
      const out = JSON.parse(
        (
          await handleStatus(
            unjoined(),
            `http://localhost:${relay.port}`,
          )
        ).content[0].text,
      ) as {
        connected: boolean
        available: { fileKey: string }[]
        nextStep: string
      }
      // The whole defect: a live channel the caller could not see.
      expect(out.available.map(a => a.fileKey)).toEqual([
        'fk-live',
      ])
      // …and the remedy names the step that works, and says outright that the
      // disruptive one is not needed.
      expect(out.nextStep).toContain('connect({fileKey})')
      expect(out.nextStep).toContain(
        'nothing needs restarting',
      )
    } finally {
      relay.stop(true)
    }
  })

  it('says the file is not open when the registry really is empty', async () => {
    const out = JSON.parse(
      (await handleStatus(unjoined())).content[0].text,
    ) as { nextStep: string }
    expect(out.nextStep).toContain('Open the file in Figma')
  })

  // When the plugin returns NO live context (null), status still reports the
  // structured connection state — a joined[] entry with the live fields absent.
  // Asserted on parsed JSON, not loose substring overlap.
  it('reports the joined file with no live context', async () => {
    const mockClient = {
      joinChannel: () =>
        Promise.resolve('joined my-channel'),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => true,
      joinedFiles: () => ['fk-1'],
      channelFor: () => 'my-channel',
    } as unknown as FigmaClient

    const result = await handleStatus(mockClient)

    expect(result.content).toHaveLength(1)
    expect(result.content[0].type).toBe('text')
    const out = JSON.parse(result.content[0].text) as {
      connected: boolean
      available?: unknown
      joined: {
        fileKey: string
        channel: string
        currentPage?: unknown
        selection?: unknown
        viewport?: unknown
      }[]
    }
    expect(out.connected).toBe(true)
    expect(out.joined[0].fileKey).toBe('fk-1')
    expect(out.joined[0].channel).toBe('my-channel')
    expect(out.available).toEqual([])
    expect(out.joined[0].currentPage).toBeUndefined()
    expect(out.joined[0].selection).toBeUndefined()
    expect(out.joined[0].viewport).toBeUndefined()
  })

  // status merges LIVE context (currentPage / selection / viewport) read PER
  // FILE via COMMANDS.STATUS; sendCommand now takes (fileKey, command, …).
  it('merges the plugin live context (currentPage, selection, viewport)', async () => {
    const sent: { fileKey: string; command: string }[] = []
    const mockClient = {
      joinChannel: () => Promise.resolve('joined'),
      sendCommand: (fileKey: string, command: string) => {
        sent.push({ fileKey, command })
        return Promise.resolve({
          currentPage: { id: 'page:1', name: 'Main' },
          selection: [
            { id: '1:42', name: 'Card', type: 'FRAME' },
          ],
          viewport: {
            center: { x: 10, y: 20 },
            zoom: 2,
          },
        })
      },
      disconnect: () => undefined,
      isConnected: () => true,
      joinedFiles: () => ['live-key'],
      channelFor: () => 'live-ch',
    } as unknown as FigmaClient

    const result = await handleStatus(mockClient)
    // Read the live context on the joined file's key with the STATUS command.
    expect(sent[0].fileKey).toBe('live-key')
    expect(sent[0].command).toBe(COMMANDS.STATUS)
    const out = JSON.parse(result.content[0].text) as {
      connected: boolean
      joined: {
        fileKey: string
        channel: string
        currentPage: { id: string; name: string }
        selection: { id: string; type: string }[]
        viewport: {
          center: { x: number; y: number }
          zoom: number
        }
      }[]
    }
    expect(out.connected).toBe(true)
    expect(out.joined[0].fileKey).toBe('live-key')
    expect(out.joined[0].channel).toBe('live-ch')
    expect(out.joined[0].currentPage).toEqual({
      id: 'page:1',
      name: 'Main',
    })
    expect(out.joined[0].selection[0].type).toBe('FRAME')
    expect(out.joined[0].viewport.zoom).toBe(2)
  })

  // Honesty: a FAILED live-context read still reports connection state — status
  // never throws and never hallucinates a context.
  it('still reports connection state when the live-context read fails', async () => {
    const mockClient = {
      joinChannel: () => Promise.resolve('joined'),
      sendCommand: () =>
        Promise.reject(new Error('command timed out')),
      disconnect: () => undefined,
      isConnected: () => true,
      joinedFiles: () => ['fk-degraded'],
      channelFor: () => 'degraded-ch',
    } as unknown as FigmaClient

    const result = await handleStatus(mockClient)
    const out = JSON.parse(result.content[0].text) as {
      connected: boolean
      joined: { channel: string; currentPage?: unknown }[]
    }
    expect(out.connected).toBe(true)
    expect(out.joined[0].channel).toBe('degraded-ch')
    expect(out.joined[0].currentPage).toBeUndefined()
  })
})

// version-handshake.md, Acceptance criteria (Unit) — "minor/major difference → the actionable error,
// surfaced on `connect` and `status`". status reported the two versions and
// left the compare to the reader, which is not the same thing: the agent is
// reading this entry precisely because something is already behaving oddly.
describe('handleStatus surfaces a version skew', () => {
  const stubRelay = (version: string): Server =>
    Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          JSON.stringify([
            {
              channel: 'file-fk-1',
              fileName: 'F',
              fileKey: 'fk-1',
              connectedAt: Date.now(),
              version,
              epoch: 'epoch-x',
            },
          ]),
          {
            headers: {
              'content-type': 'application/json',
            },
          },
        ),
    })

  const statusWith = async (
    version: string,
  ): Promise<Record<string, unknown>> => {
    const srv = stubRelay(version)
    const client = {
      joinChannel: () => Promise.resolve(''),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => true,
      joinedFiles: () => ['fk-1'],
      channelFor: () => 'file-fk-1',
    } as unknown as FigmaClient
    const result = await handleStatus(
      client,
      `http://localhost:${srv.port}`,
    )
    srv.stop(true)
    return JSON.parse(
      result.content[0].text ?? '',
    ) as Record<string, unknown>
  }

  it('flags an incompatible plugin on its joined entry', async () => {
    const out = await statusWith('0.1.0')
    const joined = out.joined as { incompatible?: string }[]
    expect(joined[0].incompatible).toContain('0.1.0')
  })

  it('omits the field when the versions agree', async () => {
    const out = await statusWith(APP_VERSION)
    const joined = out.joined as { incompatible?: string }[]
    expect(joined[0].incompatible).toBeUndefined()
  })
})

// I62 — the build fingerprint. `version` is the same string on every dev build
// under the CI-only versioning rule, so it cannot separate a fresh bundle from
// a weeks-old one. `build` can, and status carries it beside the version on
// both joined[] and available[]. The comparison is ADVISORY: `buildSkew` is a
// note on the SUCCESS reply and requireFile never consults it.
describe('handleStatus reports the build fingerprint (I62)', () => {
  const stubRelay = (build?: string): Server =>
    Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          JSON.stringify([
            {
              channel: 'file-fk-1',
              fileName: 'F',
              fileKey: 'fk-1',
              connectedAt: Date.now(),
              version: APP_VERSION,
              ...(build !== undefined ? { build } : {}),
              epoch: 'epoch-x',
            },
          ]),
          {
            headers: {
              'content-type': 'application/json',
            },
          },
        ),
    })

  const statusWith = async (
    build?: string,
  ): Promise<Record<string, unknown>> => {
    const srv = stubRelay(build)
    const client = {
      joinChannel: () => Promise.resolve(''),
      sendCommand: () => Promise.resolve(null),
      disconnect: () => undefined,
      isConnected: () => true,
      joinedFiles: () => ['fk-1'],
      channelFor: () => 'file-fk-1',
    } as unknown as FigmaClient
    const result = await handleStatus(
      client,
      `http://localhost:${srv.port}`,
    )
    srv.stop(true)
    return JSON.parse(
      result.content[0].text ?? '',
    ) as Record<string, unknown>
  }

  it('carries the plugin build on joined[] and available[], beside the version', async () => {
    const out = await statusWith(
      'a1b2c3d@2026-08-29T15:40Z',
    )
    const joined = out.joined as {
      build?: string
      serverBuild?: string
      version?: string
    }[]
    const available = out.available as { build?: string }[]
    expect(joined[0].build).toBe(
      'a1b2c3d@2026-08-29T15:40Z',
    )
    expect(joined[0].version).toBe(APP_VERSION)
    // The server names its own build too — a fingerprint one side can read
    // and the other cannot is half a comparison.
    expect(joined[0].serverBuild).toBe(BUILD_ID)
    expect(available[0].build).toBe(
      'a1b2c3d@2026-08-29T15:40Z',
    )
  })

  it('names a skew ADVISORILY, and never refuses on it', async () => {
    // The suite's own server build is SOURCE_BUILD, which is deliberately
    // silent — so this asserts the comparison against a STAMPED server pair
    // directly, and that status itself still answers.
    expect(
      buildSkew(
        'a1b2c3d@2026-08-29T15:40Z',
        'ff00aa1@2026-08-21T09:02Z',
      ),
    ).toContain('advisory')
    const out = await statusWith(
      'a1b2c3d@2026-08-29T15:40Z',
    )
    expect(out.connected).toBe(true)
  })

  it('says nothing when the plugin predates the stamp', async () => {
    const out = await statusWith()
    const joined = out.joined as {
      build?: string
      buildSkew?: string
    }[]
    expect(joined[0].build).toBeUndefined()
    expect(joined[0].buildSkew).toBeUndefined()
  })
})
