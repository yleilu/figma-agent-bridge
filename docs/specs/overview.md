---
title: figma-agent-bridge Overview — Implementation Map & Tool Contract
created: 2026-06-22T17:00:00+08:00
tags:
  - spec
  - figma-bridge
  - overview
  - tool-contract
type: spec
related:
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/architecture]]"
  - "[[figma-bridge/docs/specs/tool-surface]]"
  - "[[figma-bridge/docs/specs/plugin-presence]]"
  - "[[figma-bridge/docs/specs/connection-liveness]]"
  - "[[figma-bridge/docs/specs/change-feed]]"
  - "[[figma-bridge/docs/specs/expression-formats]]"
---

# figma-agent-bridge — Overview

## Requirements

### Purpose
This spec obeys [[figma-bridge/docs/principles|the principles]]. It is the implementation-level
map of the bridge as an artifact. It also states the one cross-cutting tool contract that the
principles preamble leaves to the specs. It implements principle 1 (uniform
contract) and the result-shape half of principles 4 and 7. It is the single source of truth for the relay
address and for the addressing model. Read [[figma-bridge/docs/specs/tool-surface|the tool-surface
spec]] for the per-tool truth. [[figma-bridge/docs/specs/expression-formats|expression-formats]]
holds the value grammar.

### Intent
1. Each process must find the relay from one rule: `PORT` with the default 18080, and `RELAY_URL`
   in place of the whole websocket URL when the relay is not local. The bridge has no runtime
   discovery, no probe and no broadcast.
2. `scripts/start-mcp.sh` must start the relay only when nothing listens on `$PORT`, and it must
   then start the MCP server.
3. Each open file must have its own channel, bound to its `fileKey`, so that the server drives one
   specific file with no ambiguity and a reload rejoins the channel of the same file.
4. The availability registry must hold exactly the files that have a live Figma plugin. An entry
   must live exactly as long as the socket of the Figma plugin that registered it.
5. Each file-addressed tool must take an explicit per-call `fileKey` parameter. The server must
   never stamp the `fileKey` from the connection.
6. Each file must be addressable by its `synthKey` (`fileKey ?? channel`), so that no tool sees a
   `null` identity and an unsaved file is addressable on the same terms as a saved one.
7. An unavailable target must fail and ask the agent to choose. The server must never fall back
   to another available file, not even the only one open.
8. The Figma plugin must refuse a command whose `meta.fileKey` does not match `figma.fileKey`, so
   that a stale registry entry never lands a write in the wrong file.
9. `close_plugin` must stay an internal relay command and never become an MCP tool.
10. A write returns a plain object or array, never a node reference. Non-fatal notes go in
    `warnings[]`.
11. `inspect` must be the only read that returns YAML. Each other read must return JSON.
12. Every failure must carry a `code`, so that an agent can branch on it without first testing
    whether the field is there. The server must never report an unrecognised failure as
    `INVALID_PARAM`.
13. A hop that cannot deliver a frame must fail with `TRANSPORT_DROPPED`. It must never drop the
    frame silently.
14. A version skew between the Figma plugin and the server must fail with `INCOMPATIBLE`, a code
    apart from `DISCONNECTED`.
15. Only the multi-target paths may partially succeed. Each single-target tool must either fully
    succeed or return one error envelope.
16. Each file-addressed tool must pass the shared connection and addressing gate before its
    handler, and each handler must run the fixed handler sequence, so that failures appear
    consistently.

## Design

### What it is

Serves intents 3 and 4.

The bridge is a bun monorepo (`figma-agent-bridge`, npm workspaces over `packages/*`). It
realizes the three principle layers.
[[figma-bridge/docs/architecture|architecture.md]] holds the layer detail and the data flow.
This section is the at-a-glance map of the workspaces.

| Package | npm name | Layer | Role |
|---|---|---|---|
| `shared` | `@figma-agent-bridge/shared` | bridge/tool | One vocabulary: `NodeSpec`/`ParsedNode` schemas, types, constants, zod schemas. The relay and the server depend on it. |
| `relay` | `@figma-agent-bridge/relay` | bridge | WebSocket relay. It pairs the MCP server with each file's Figma plugin over that file's own channel (one file, one channel — principle 3). It keeps the availability registry (`fileKey → {channel, fileName, connectedAt, epoch}`). Default port 18080. |
| `figma-plugin` | `@figma-agent-bridge/figma-plugin` | bridge | The Figma plugin (React UI + sandbox `code`). It runs commands inside Figma. It is the only layer that touches `figma.*`. Vite builds it (two configs: `ui`, `code`). |
| `server` | `@figma-agent-bridge/server` | tool | The MCP server, the agent-facing tool surface. It parses expressions, owns the typed error envelope and sends commands over the relay. |
| `cli` | `@figma-agent-bridge/cli` | — | CLI entry. |
| `branding` | `@figma-agent-bridge/branding` | — | Source of truth for the brand mark. Source-only (no build), consumed as TypeScript. |
| `worker` | `@figma-agent-bridge/worker` | — | CloudFlare Worker behind the feedback send-flow's anonymous filing path ([[figma-bridge/docs/specs/feedback-system\|feedback-system.md]] is authoritative). |

The server consumes `shared`. The relay consumes `shared`. The server dev-depends on `relay`.

### Build / run / test

Serves intents 1 and 2.

All scripts run from the repo root (`bun run <script>`) unless noted.

- **`dev`** watch-builds the Figma plugin (UI + code) and runs the relay concurrently. It is the
  working loop for Figma plugin changes and transport changes.
- **`relay`** / **`server`** run a single workspace's `start` (`bun run src/index.ts`).
- **`test`** runs `bun test` across every workspace. **`typecheck`** runs `tsc --noEmit` across
  every workspace.
- **`format`** / **`format:check`** run Prettier. **`lint`** / **`lint:fix`** run ESLint.
- **`packages/figma-plugin` `build`** builds the production bundle of the Figma plugin
  (`vite build` ×2 configs).

**Starting the MCP stack:** `scripts/start-mcp.sh`. The script starts the relay if nothing
listens on `$PORT` (default 18080). It then waits up to ~5s for the relay. It then `exec`s the
server and passes the args to it.

**Relay address.** This spec is the single source of truth for the relay address. The port is not
a hard coupling. The server reads `PORT`. The server uses the compiled `DEFAULT_PORT` (18080)
when `PORT` is absent. `RELAY_URL` overrides the whole websocket URL when the relay is not local.
There is no runtime discovery, no probe and no broadcast, because a variable plus a default
already satisfies the requirement. Other specs link here rather than
restating this. A mechanism described in four places is a mechanism that will be wrong in three
of them.

### Connection lifecycle

Serves intents 3, 4, 5, 6, 7, 8 and 9.

The Figma plugin (`figma-plugin`) is the only layer that opens the WebSocket to the relay. Every
open file runs its own Figma plugin instance. Each file gets its own channel, so the server
drives one specific file with no ambiguity (principle 3). The lifecycle contract follows.

- **File identity (principle 3).** Each file has its own **`fileKey`** (`figma.fileKey`), a
  stable per-file id. `figma.fileKey` requires **`"enablePrivatePluginApi": true`** in the
  manifest. It resolves for a dev-loaded (manifest-imported) Figma plugin, which is the project's
  distribution ([[figma-bridge/docs/specs/dev-ops|dev-ops.md]] §3.8). `figma.fileKey` is expected
  to be `undefined` for a never-saved file. See §5 of the reference.
  `fileName` (`figma.root.name`) is the human-readable label. It is the fallback identity when
  `fileKey` is absent. Figma has no API for "which file is frontmost/active". See [[figma-bridge/docs/reference/figma-file-identity-and-activation]].
- **One file, one channel.** The Figma plugin binds its channel to its `fileKey`, so a reload
  deterministically rejoins the same file's channel. It registers `{ fileKey, channel,
  fileName }`. The channel never lives in `figma.clientStorage`. That store is per-user, and
  every file shares it, so every open file's Figma plugin would rejoin the same channel, and the
  relay would broadcast each command to all of them. That is the multi-file collision. When `fileKey` is unavailable (a never-saved file), the
  Figma plugin uses a per-session channel instead. It registers that channel under `fileName`.
  Reload determinism there is best-effort.
- **Availability, not activity (the availability registry).** The relay keeps
  `{ fileKey → { channel, fileName, connectedAt, epoch, version, build } }`. The registry holds
  the files with a live Figma plugin (reachable/writable). The relay binds each entry to the
  registering Figma plugin's socket. A Figma plugin's `register` on a channel that it joined
  creates the entry. From a new socket the same `register` rebinds the existing entry and
  refreshes its fields in place. Every binding mints a fresh `connectedAt`, so that value
  identifies one Figma plugin connection, not one channel. `build` (I62) is likewise
  per-CONNECTION, and the relay never inherits it from the previous entry. It names the BUILD
  that the registering sandbox bundle came from. If the relay carried the old id forward, the
  entry would report a freshly installed bundle under the id of the bundle it replaced. See
  [[figma-bridge/docs/specs/version-handshake|version-handshake.md]]. The entry then lives
  exactly as long as that socket. An explicit `leave` frame (a clean Figma plugin close) removes
  it. The socket's `close` removes it. A missed heartbeat also removes it
  (`DEFAULT_HEARTBEAT_INTERVAL = 10_000` ms → dead within ~2 ticks). Closing a file therefore
  drops it from the set. That happens even while other members (the MCP server) still hold the
  channel open. Channel membership is a different fact from availability. A channel with members
  but no registered Figma plugin has no entry, because the registry answers which files have a
  live Figma plugin. It does not answer which channels exist.
  [[figma-bridge/docs/specs/connection-liveness|connection-liveness.md]] owns the interval and
  the companion command-liveness watchdog. That watchdog fast-fails a command sent to a
  Figma plugin that died mid-use. This is availability, a transport fact, not activity.
  Figma exposes no "frontmost/active file" signal, so the agent never guesses which file is
  meant. `fileName`
  is populated reliably at register time. The register frame can leave before the main-thread
  file name arrives. So the Figma plugin carries `fileKey` and `fileName` on register, and it
  re-sends them when the name arrives late.
  The entry also carries the Figma plugin `version` (the **principle 2** handshake). The relay enriches
  the entry with the user's `currentPage` and `selected` count. The Figma plugin self-reports
  these presence fields, first on `register` and then through a dedicated `presence` frame. That
  frame leaves the connection-level fields untouched. The fields serve passive turn-start
  awareness, and [[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]] owns them. The
  entry further carries the Figma plugin's connection **`epoch`**, refreshed on every
  `register`. A re-register onto an entry that already exists refreshes it too. A consumer that
  reads `/channels` can therefore tell one Figma plugin connection from the next without
  receiving a frame. [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] owns the
  nonce itself, who mints it and where else it rides.
  [[figma-bridge/docs/specs/change-feed|change-feed.md]] owns what a change in it means.
- **Addressing model (principle 3).** This spec is the single source of truth for the addressing model.
  Every tool takes an explicit **per-call `fileKey`** parameter. The parameter names the file the
  tool operates on. The identity follows principle 3, and `fileKey` is the canonical param name
  everywhere. `connect` establishes the pairing and the availability. The server does not stamp
  the `fileKey` from the connection. The agent addresses files per call. On the wire the
  `fileKey` rides in the command's `meta` block.
  [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] owns the request-metadata
  mechanism. Other specs link here rather than restating it.

  The addressable identity is the **`synthKey`**: `fileKey ?? channel`. The `synthKey` is a
  registry entry's `fileKey` when the file has one. It is the entry's `channel` when the file has
  none, which is a never-saved file. The agent passes this value as the `fileKey` param.
  Everything downstream keys a file by it. The file gate matches against it. The availability
  listing reports it. The presence block renders it. A frame that the Figma plugin pushes stamps
  it. One name, one rule: a tool never sees a `null` identity. An unsaved file is addressable on
  the same terms as a saved one.

  An unsaved file's channel is per Figma plugin session, and so is its synthKey. The channel is
  stable across that session's reconnects. A Figma plugin reload mints a new one. An unsaved file
  therefore reappears at a new address after a reload, never as the same file that rejoins.
  Anything keyed by the old synthKey is orphaned. A saved file's synthKey is its `fileKey`, and
  it is stable indefinitely.
- **Targeting + guard (principle 3).** The agent names a target file by `fileKey`. The server resolves it
  against the availability registry, and it drives only that file's channel. An unavailable
  target fails and asks the agent to choose. A target is unavailable when the file is closed or
  when it never matched. The server never silently uses another available file, not even the only
  open one. Defense-in-depth: each command carries its `meta.fileKey`. The Figma plugin refuses
  to run the command if `figma.fileKey` does not match. A stale registry entry can therefore
  never land a write in the wrong file.
  [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] defines the command envelope
  that carries `meta.fileKey`.
- **`close_plugin` (internal lifecycle command, not a tool).** `close_plugin` is a relay command
  that calls `figma.closePlugin()` for a deterministic teardown. The dev `rebuild → close →
  reopen` reload loop uses it, so the Figma plugin's new code loads. It is deliberately not an MCP
  tool. The agent uses `connect` and `status` to pair and to read connection state. A close of
  the Figma plugin is a dev-workflow teardown instead, not a `figma.*` capability that the agent
  composes during design work. The tool surface therefore stays unchanged.
  [[figma-bridge/docs/specs/tool-surface|tool-surface.md]] is authoritative for its count.

### Tool contract (cross-cutting result / error shape)

Serves intents 10 to 16.

The principles demote the mechanism of principle 1's "uniform contract" to the specs. This section is that
mechanism. It is the shape every tool obeys, so the agent learns one envelope, not one per tool.
It is normative for all tools.
[[figma-bridge/docs/specs/tool-surface|tool-surface.md]] is authoritative for what each
individual tool returns within these rules.
[[figma-bridge/docs/specs/expression-formats|expression-formats.md]] is authoritative for the
value grammar inside payloads.

#### Transport envelope

Serves intent 10.

Every call returns the MCP `ToolResult`:
`{ content: ({ type:'text'; text:string } | { type:'image'; data:string; mimeType:string })[] }`.

#### Success payloads — plain serializable objects

Serves intents 10 and 11.

- **Writes** return `JSON.stringify(result, null, 2)` of a plain object (`{ id, name, type, … }`)
  or of an array. A write never returns a Figma node reference. A node-write returns at minimum
  `{ id, name, type }` plus operation-salient fields. The reply also has one structured
  `warnings[]` list. That list is the canonical channel for non-fatal notes, for example
  `createSlot` unavailable or an auto-layout no-op. Each degrade, no-op or stated value that did not
  hold is one entry. The entries of the Figma plugin come first, then the entries of the server. A
  write never appends loose `Warning:` prose after the JSON body.
  [[figma-bridge/docs/specs/tool-surface|tool-surface.md]] defines the reply shape of each tool,
  and which replies omit the key when nothing degraded.
- **Reads** have exactly one YAML reader: **`inspect`**. Its whole job is a compact, scannable
  view of a tree for a human and an agent (principles 6 and 7).
  [[figma-bridge/docs/specs/expression-formats|expression-formats.md]] defines its atom and
  struct rendering. Every other read returns JSON: `get_node`, `get_nodes`, `get_selection`,
  `list_pages`, `search`, `get_styles`, `get_variables`, `get_components`, `list_fonts`,
  `get_plugin_data`, `get_reactions`, `get_annotations`, and every non-facade meta-read. One
  reader deviates, and this spec names the deviation. A per-tool serialization choice is exactly
  the drift principle 1 forbids.
- **`export`** returns an `image` block (PNG/JPG/PDF) or a `text` block (SVG).

#### Error envelope — server-owned, typed

Serves intents 12, 13 and 14.

Every error has the same shape: `{ error: string, code: ErrorCode }`. The server returns it as
one JSON `text` block.

`ErrorCode = 'NODE_NOT_FOUND' | 'INVALID_PARAM' | 'FONT_LOAD_FAILED' | 'DISCONNECTED' | 'TIMEOUT' | 'UNSUPPORTED_NODE_TYPE' | 'API_UNAVAILABLE' | 'WRONG_EDITOR' | 'LIBRARY_UNPUBLISHED' | 'WRONG_FILE' | 'INCOMPATIBLE' | 'TRANSPORT_DROPPED' | 'PLUGIN_ERROR'`.

**Every failure carries a code.** `PLUGIN_ERROR` is the honest fallback for a failure that the
server cannot place in any other code. It means "Figma failed and the server cannot say more".
Because `PLUGIN_ERROR` exists, the classifier never has to choose between a wrong code and no
code. An agent can branch on `code`. The agent does not need to test whether the field is there.
The server never reports an unrecognised failure as `INVALID_PARAM`. Such a report names the
agent's parameters as the cause when they were not the cause. It sends the agent into a retry
that it can never win.

`TRANSPORT_DROPPED` is the "frame never arrived" code. The connection is up and the Figma plugin
is healthy, but a hop between them could not carry the frame. `TIMEOUT` is different. It says
only that no answer came, and it leaves the agent to guess why. A wrong guess is expensive,
because a lost frame is safely retryable, while a timeout may mean the work is still running.
`TRANSPORT_DROPPED` is equally distinct from `PLUGIN_ERROR`. Figma did not fail. A hop that
cannot deliver must say so rather than drop the frame. Silence here is the worst failure the
bridge can cause. The caller learns nothing, and the symptom points somewhere else entirely
(principle 1).

`INCOMPATIBLE` is the version skew code (principle 2) for the Figma plugin and the server. It is distinct
from `DISCONNECTED`. The agent is connected, but the build is incompatible, so a retry of
`connect` does not help. The server reports `INCOMPATIBLE` when the major.minor compare fails.
See [[figma-bridge/docs/specs/version-handshake|version-handshake.md]].

The server owns the mapping from connection state plus known Figma plugin error strings to a
code. The server adds the `code`. The Figma plugin returns `{ error: string }`, and the server
enriches it (fork F-B). `DISCONNECTED` replaces the
legacy free-text "Not connected" string. `API_UNAVAILABLE` is the feature-detect degrade path
(principle 10). `WRONG_EDITOR` guards design-only APIs.

#### Partial success — `{ results, errors[] }`

Serves intent 15.

Only the multi-target paths can partially succeed. They are the generic `batch` tool plus the
legitimate array-envelope tools: `create_tree` (sibling-array form), `create_styles`,
`create_variables`, `update_styles`, `update_variables`, and `get_nodes`. Their payload carries
`results` and `errors[]` (`{ index, error, code }`). Every single-target tool either fully
succeeds or returns one error envelope. It never partially succeeds.
[[figma-bridge/docs/specs/tool-surface|tool-surface.md]] is the authoritative source for each
tool's exact return shape, so this set stays in sync there.

#### Handler order

Serves intent 16.

The shared `withFile`/`requireFile` wrapper holds the connection gate and the addressing
gate. That wrapper registers every file-addressed tool. It runs before the handler. It returns
`DISCONNECTED` when no Figma plugin is there. It returns `WRONG_FILE` when the `fileKey` is not
available, which means ASK, never guess (principle 3). It returns `INCOMPATIBLE` on a principle 2 version skew. No
handler holds a connection check of its own. Each handler then runs a fixed sequence, so
failures appear consistently. The sequence is: input cross-validation → convert expressions
server-side → `sendCommand` → null-result guard → `result.error` guard → success.
The handler holds the cross-field validation, not the zod schema. A tool name may differ from
a Figma plugin command string. For example, the tool `inspect` maps to the command `get_node`.
The six setters map to the command `update_node` with field-scoped payloads. `export` and a
large `create_tree` pass a
larger `timeoutMs`. This whole section is a cross-cutting summary of the contract every tool
obeys. [[figma-bridge/docs/specs/tool-surface|tool-surface.md]] is authoritative for any single
tool's exact return shape and per-tool deviations.

## Acceptance criteria

Run each command from the repository root. Each command passes when it exits 0.

- [ ] `(cd packages/shared && bun test test/constants.test.ts -t 'DEFAULT_PORT')` (intent 1).
- [ ] With a listener on `$PORT`, `scripts/start-mcp.sh` starts no relay and then starts the MCP server. With no listener, it starts the relay first (intent 2).
- [ ] `(cd packages/figma-plugin && bun test src/file-channel.test.ts -t 'deriveChannel')` (intent 3).
- [ ] `(cd packages/relay && bun test test/relay.test.ts -t 'channel registry')` (intent 4).
- [ ] `(cd packages/server && bun test test/figma-client.test.ts -t 'figma-client meta stamping|figma-client multi-file')` (intent 5).
- [ ] `(cd packages/server && bun test test/integration/per-file-registry.test.ts)` (intent 6).
- [ ] `(cd packages/server && bun test test/session.test.ts -t 'handleConnect file targeting|connect/status multi-file contract')` (intents 6 and 7).
- [ ] `(cd packages/server && bun test test/integration/unavailable-target.test.ts)` (intent 7).
- [ ] `(cd packages/server && bun test test/integration/target-guard.test.ts)` (intent 8).
- [ ] `(cd packages/shared && bun test test/identity-guard.test.ts)` (intent 8).
- [ ] `(cd packages/figma-plugin && bun test src/file-channel.test.ts -t 'isTargetMismatch')` (intent 8).
- [ ] `! grep -rq close_plugin packages/server/src`. No server source file names `close_plugin`, so no MCP tool carries it (intent 9).
- [ ] A write reply is the `JSON.stringify` text of a plain object or an array. It never holds a Figma node reference (intent 10).
- [ ] `(cd packages/server && bun test test/tools/warning-channel-guard.test.ts)`. A non-fatal note reaches the caller in the structured `warnings[]` list, never as loose `Warning:` prose (intent 10).
- [ ] `inspect` returns YAML. Each other read returns JSON (intent 11).
- [ ] `(cd packages/server && bun test test/tools/error-envelope-guard.test.ts test/errors.test.ts)` (intents 12 and 13).
- [ ] `(cd packages/server && bun test test/figma-client.test.ts -t 'settles a pending command from a relay drop notice')` (intent 13).
- [ ] `(cd packages/server && bun test test/session.test.ts -t 'handleConnect version handshake')` (intent 14).
- [ ] `(cd packages/server && bun test test/tools/session.test.ts -t 'INCOMPATIBLE|version skew')` (intent 14).
- [ ] Only `batch`, the sibling-array form of `create_tree`, `create_styles`, `create_variables`, `update_styles`, `update_variables` and `get_nodes` return `{ results, errors[] }`. Each other tool returns its full result or one error envelope (intent 15).
- [ ] `(cd packages/server && bun test test/tools/with-file.test.ts)` (intents 5, 7 and 16).
