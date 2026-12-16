---
title: figma-agent-bridge Architecture
created: 2026-06-22T17:00:00+08:00
tags:
  - spec
  - figma-bridge
  - architecture
type: spec
related:
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/specs/tool-surface]]"
  - "[[figma-bridge/docs/specs/expression-formats]]"
  - "[[figma-bridge/docs/milestones/README]]"
---

# figma-agent-bridge — Architecture

> This doc obeys [[figma-bridge/docs/principles|the principles]]. This doc holds
> the mechanism the principles' preamble deliberately defers here. The
> [[figma-bridge/docs/specs/tool-surface|specs]] hold the per-tool contracts. This doc does
> not. This doc is the map of how the system is built.

## Data flow

One request crosses four hops. The same four hops carry the result back:

```mermaid
flowchart LR
    Agent[agent] -->|MCP/stdio| Server[MCP server]
    Server -->|WebSocket| Relay[relay]
    Relay -->|WebSocket| Plugin[Figma plugin]
    Plugin --> Figma[Figma]
    Figma -.->|result| Agent
```

1. **Agent → MCP server.** The agent calls a tool over MCP. The transport is stdio. The
   shared Zod schemas validate the params.
2. **MCP server → relay.** The server parses expressions into Figma-ready values. See below.
   The server wraps the work as a `{ id, command, params }` message. It sends the message over
   its WebSocket to the relay, on the target file's channel. One file, one channel (principle 3).
3. **Relay → Figma plugin.** The relay is dumb pub/sub. It broadcasts the message to every
   client on that channel. The paired Figma plugin is the one that receives it.
4. **Figma plugin → Figma.** The Figma plugin's UI iframe forwards the command to `code.ts`.
   `code.ts` is the QuickJS main thread. It runs the command against the Figma Plugin API. It
   only assigns the pre-parsed values. It does not parse.
5. **Back.** The Figma plugin posts `{ id, result }` or `{ id, error }` to its UI iframe. The
   UI iframe sends the message over the same WebSocket. The relay broadcasts the message. The
   server matches the `id` to the pending request. The server resolves the agent's tool call.

The request path realizes the three layers of [[figma-bridge/docs/principles|the principles]].
The **bridge** is the server transport, the relay and the Figma plugin (principle 1). The **tool
layer** is the server's MCP tools (principles 4-11). The **plugin layer** holds skills, agents and
commands. It sits above the agent, and it is out of band of this request path (principle 14).

## The packages

A Bun monorepo, `packages/*`. Each package has one responsibility. The directory is the
roster: a package exists here iff it exists there.

| Package | Layer | Responsibility |
|---|---|---|
| `shared` | — | Single source of truth for types, Zod schemas, and constants (`DEFAULT_PORT`, `APP_NAME`). Every runtime package imports it, so message shapes and tool params never drift. |
| `server` | tool + bridge (transport) | The MCP server — the brain. Registers the tool surface, validates params, **parses all expressions** (`parser.ts` / `expression-parser.ts`), and owns the WebSocket client to the relay (`figma-client.ts`) plus relay bootstrap (`ensure-relay.ts`). |
| `relay` | bridge | A minimal WebSocket pub/sub. It tracks channels. It broadcasts each message to all clients on that channel. It holds no design semantics and no request state. It only routes. |
| `figma-plugin` | bridge | The Figma plugin (Vite + React UI iframe, plain-TS `code.ts` main thread). The UI iframe is the WebSocket client to the relay, and the channel pairer. `code.ts` is a thin executor that calls the Figma API and assigns parsed values. |
| `branding` | — | Single source of truth for the visual identity — the generated logo (SVG + data URIs), brand colour, icon sizes. Every surface that renders or packages the mark imports it, so no artwork is hand-copied. |
| `worker` | — | A Cloudflare Worker fronting the feedback rail: it holds the GitHub credential so a filed bug/proposal needs no token on the user's machine. Contract in [[figma-bridge/docs/specs/feedback-system|feedback-system.md]]. |
| `cli` | — | Cloud/headless client. Stub for now. |

> Note the deliberate naming split from the principles. The **Figma plugin** here is part of
> the bridge. The **plugin layer** (principle 14) means the Claude Code plugin: skills, agents and
> commands. The Claude Code plugin is not a package in this repo.

## Mechanism (demoted from the principles)

These are the mechanism details the principles point here for.

### All Figma access is async
The Figma Plugin API's modern surface is promise-based, and `code.ts` uses it
throughout: `getNodeByIdAsync`, `importComponentByKeyAsync`, `loadFontAsync`,
`getStyleByIdAsync`, and peers. The executor awaits these rather than touching the
deprecated synchronous accessors. Every command handler is therefore async end to end.

### The server parses; the plugin only assigns
The server parses the [[figma-bridge/docs/specs/expression-formats|single expression grammar]]
(principle 11) once, server-side, before anything crosses the wire. Colors, fonts, effects, layout,
sizing, constraints, strokes, and text all become concrete Figma-ready values in the MCP
server. `code.ts` receives those values and assigns them to nodes. It never interprets an
expression string. This keeps the QuickJS main thread thin. It also keeps one grammar with one
parser. There is no per-tool, per-side drift.

### Transport: per-file channels, id-correlated request/response
The server holds a WebSocket to the relay. Each outbound command carries a **`meta`** block:
`meta { fileKey, sessionId, requestId }`. That block generalizes the old flat `targetFileKey`.
[[figma-bridge/docs/specs/request-envelope|request-envelope.md]] owns the envelope. `requestId`
is the unique correlation id. `genId('cmd')` (nanoid) creates it, not inline
`crypto.randomUUID()`. That call throws in the Figma plugin's UI iframe.
[[figma-bridge/docs/specs/id-generation|id-generation.md]] is the authority for id generation.
`sessionId` is the Claude Code `session_id`. A `PreToolUse` hook injects it into each call.
`sessionId` is a reserved, server-managed field the agent never sets. The server keeps a
pending-request map keyed by `requestId`. The server matches each response back by
`requestId`. The response resolves the originating promise. On `error` the response rejects
it.

**One file, one channel (principle 3).** Each connected file's Figma plugin is on its own channel,
keyed by the file's `fileKey`. The connected files do not share one channel. The prior design
stored one `channel-id` in `figma.clientStorage`. That store is per-user, and every open file
shares it. So every file's Figma plugin rejoined the same channel, and a command broadcast to
all of them. That is the multi-file collision this replaces. The server drives one file at a
time. It resolves a target `fileKey` to that file's channel, and operates only there.

**Availability registry (relay).** The relay maintains `{ fileKey → { channel, fileName,
connectedAt } }`. That map holds the files with a live Figma plugin. Those files are reachable
and writable. The WebSocket lifecycle keeps the map current. A Figma plugin's `register` adds
its entry. The socket's `close` removes the entry. A missed heartbeat (`removeClient`) removes
it too. So "which files are available" is a transport fact the relay already owns. No Figma
focus/active-file API is involved. None exists. The agent reads this set to choose a target.

**Identity guard (principle 3).** A command carries its `meta.fileKey`. The Figma plugin refuses to run
the command when `figma.fileKey` does not match. So even a stale registry entry can never land
a write in the wrong file. When the target `fileKey` is not in the registry, the command
fails. The agent is asked to choose. The command is never silently retargeted to another
available file.

- **Default timeout:** 30s per command (`3e4` ms in `figma-client.ts`). Callers may override
  the timeout per command. On timeout the server drops the pending entry, and the call
  rejects.
- **Reconnection:** the client recovers a dropped relay connection. In-flight requests that
  cannot complete are rejected, so the agent never hangs silently.

### Default port
The relay and the server both default to 18080 (`DEFAULT_PORT` in `shared`). The `PORT` and
`RELAY_URL` env vars can override that port. The server starts the relay if no relay already
listens (`ensure-relay.ts`).

### Error and result contract
Every reply is `{ id, result }` or `{ id, error }`. The shape is uniform, and it is forwarded
faithfully (principle 1). The relay never rewrites payloads. The server reports results and typed
errors to the agent. The server does not interpret what a node means.
