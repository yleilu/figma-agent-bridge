// create-image.test.ts — handleCreateImage.
//
// create_image is a mutation routed through formatMutationResult, but it is
// also principle 10 degrade-aware: when the plugin cannot fetch/create the image it
// replies with {warnings:[…]} (NO hash, NO error), so the handler reports
// success-with-warnings, NEVER an error. The handler also validates the
// url-XOR-bytes constraint before sending. Asserts on REAL handler output.

import { describe, expect, it } from 'bun:test'
import { COMMANDS } from '@figma-agent-bridge/shared'
import type { ScopedFigmaClient } from '@figma-agent-bridge/server/figma-client'
import { handleCreateImage } from '@figma-agent-bridge/server/tools/create-image'

type Sent = {
  command: string
  params?: Record<string, unknown>
}

const stubClient = (opts: {
  reply?: unknown
  sent?: Sent[]
}): ScopedFigmaClient => ({
  fileKey: 'fk-test',
  sendCommand: async (
    command: string,
    params?: Record<string, unknown>,
  ) => {
    opts.sent?.push({ command, params })
    return opts.reply ?? null
  },
})

describe('handleCreateImage', () => {
  it('forwards COMMANDS.CREATE_IMAGE with {url} and emits {hash}', async () => {
    const sent: Sent[] = []
    const result = await handleCreateImage(
      { url: 'https://x/y.png' },
      stubClient({ sent, reply: { hash: 'img:abc123' } }),
    )
    expect(sent[0].command).toBe(COMMANDS.CREATE_IMAGE)
    expect(sent[0].params).toEqual({
      url: 'https://x/y.png',
    })
    const out = JSON.parse(result.content[0].text) as {
      hash: string
    }
    expect(out.hash).toBe('img:abc123')
  })

  it('forwards {bytes} and emits {hash}', async () => {
    const sent: Sent[] = []
    await handleCreateImage(
      { bytes: [1, 2, 3] },
      stubClient({ sent, reply: { hash: 'img:def' } }),
    )
    expect(sent[0].params).toEqual({ bytes: [1, 2, 3] })
  })

  it('rejects when NEITHER url nor bytes is supplied (no send)', async () => {
    const sent: Sent[] = []
    const result = await handleCreateImage(
      {},
      stubClient({ sent, reply: { hash: 'never' } }),
    )
    expect(sent).toHaveLength(0)
    const data = JSON.parse(result.content[0].text) as {
      error: string
      code: string
    }
    expect(data.code).toBe('INVALID_PARAM')
    expect(data.error).toContain('url or bytes')
  })

  it('rejects when BOTH url and bytes are supplied (no send)', async () => {
    const sent: Sent[] = []
    const result = await handleCreateImage(
      { url: 'https://x/y.png', bytes: [1] },
      stubClient({ sent, reply: { hash: 'never' } }),
    )
    expect(sent).toHaveLength(0)
    expect(JSON.parse(result.content[0].text).code).toBe(
      'INVALID_PARAM',
    )
  })

  it('Principle 10 degrade: surfaces a {warnings} reply as success, NEVER an error', async () => {
    const result = await handleCreateImage(
      { url: 'degrade:nope' },
      stubClient({
        reply: {
          warnings: [
            'createImageAsync failed (network/feature unavailable): boom',
          ],
        },
      }),
    )
    const out = JSON.parse(result.content[0].text) as {
      hash?: string
      warnings?: string[]
    }
    expect(out.hash).toBeUndefined()
    expect(out.warnings).toBeDefined()
    expect(result.content[0].text).not.toContain('Error:')
  })

  it('Principle 10 degrade (bytes path): surfaces a {warnings} reply as success, NEVER an error', async () => {
    const result = await handleCreateImage(
      { bytes: [] },
      stubClient({
        reply: {
          warnings: [
            'createImage failed (invalid bytes/feature unavailable)',
          ],
        },
      }),
    )
    const out = JSON.parse(result.content[0].text) as {
      hash?: string
      warnings?: string[]
    }
    expect(out.hash).toBeUndefined()
    expect(out.warnings).toBeDefined()
    expect(result.content[0].text).not.toContain('Error:')
  })

  it('returns failure text on a null reply', async () => {
    const result = await handleCreateImage(
      { url: 'https://x/y.png' },
      stubClient({ reply: null }),
    )
    expect(JSON.parse(result.content[0].text)).toEqual({
      error: 'Failed to create image.',
      code: 'PLUGIN_ERROR',
    })
  })
})
