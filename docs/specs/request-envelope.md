---
title: "Request Envelope & Metadata"
created: 2026-07-09T19:15:00+08:00
tags:
  - figma-bridge
  - specs
  - protocol
  - meta
  - addressing
  - session
type: spec
related:
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/specs/version-handshake]]"
  - "[[figma-bridge/docs/specs/change-feed]]"
  - "[[figma-bridge/docs/specs/tool-surface]]"
  - "[[figma-bridge/docs/specs/claude-plugin]]"
  - "[[figma-bridge/docs/specs/id-generation]]"
  - "[[figma-bridge/docs/principles]]"
---

# Request Envelope & Metadata

## Requirements

### Purpose
This spec defines the wire envelope and the request-metadata (`meta`) plane: how the file identity
and the ambient request headers ride each frame between the server and the Figma plugin.

### Intent
1. A value that the agent chooses must be a tool param. A value that the server or the platform
   provides must be a header in `meta`, and the agent never authors it.
2. The identity hook must write the identity fields last, so that it overwrites any value that the
   agent supplied.
3. Exactly one `PreToolUse` hook must write the identity fields. The injection must never be split
   across two hooks.
4. The server must remember the first non-empty injected `sessionId` for the life of the process.
   It must use that value, not the arguments field, for its own writes.
5. The identity headers must carry the platform's own ids (`session_id`, `agent_id`, `agent_type`)
   unchanged, so that a consumer matches the ids of the lifecycle hooks with no mapping table.
6. Each `meta` field that this spec defines must reach the far side of the relay. The shapes in
   this spec and `metaSchema` must change together.
7. Each identity field must appear once on the wire, in `meta`, never also in the forwarded
   `params`.
8. The server must mint `requestId` for each request, unique across all channels, and use it only
   for correlation. The agent never sees it.
9. `epoch` must name one Figma plugin connection. The UI iframe mints a new value on each register
   or reconnect, and the value rides the `register` frame and every push frame. A consumer must
   compare it for equality only.
10. A push must carry a per-connection `seq` that starts at `0` and increments by one per frame, so
    that a consumer detects a dropped frame.
11. A push must carry no `sessionId`, no `agentId`, no `agentType` and no `requestId`.

## Design

This spec obeys [[figma-bridge/docs/principles|the principles]]. This is **mechanism**, not policy.
The envelope and the plane carry **principle 1**'s uniform contract and **principle 3**'s per-file addressing. At
connection level they also carry **principle 2**'s version handshake.
[[figma-bridge/docs/specs/overview|overview.md]] owns the addressing policy: a per-call `fileKey`,
never a guess. This spec owns how that identity rides the wire, and how the ambient request headers
ride it. One fact, one place: the specs that use a field defined here reference it, and never
redefine it.

### Overview

Serves intent 1.

Every command the server sends to a file's Figma plugin is one JSON frame. Every reply and every push
back is one JSON frame too. Two kinds of information ride that frame, and the split between them is
the whole point. It is the same split as an HTTP request's **body vs. headers**:

- **The agent's intent:** which tool, on which file, with what arguments. This is the body
  (`command` and `params`). The file target is the one part of the body that must be explicit.
- **Ambient request metadata:** who is asking: the session, and which agent inside it. It also says
  which request, for correlation. The agent never authors this metadata. The hook or the server
  stamps it for the agent. This is the headers (`meta`).

One rule makes this clean. **A value is a param if the agent chooses it. It is a header if the
server or the platform provides it.** Everything below follows from that one distinction.

### The taxonomy

Serves intents 1, 8 and 9.

#### Per-request `meta` — rides every command

Serves intents 1, 5 and 8.

| Field | Kind | Generator · when · how | Consumers |
|---|---|---|---|
| `fileKey` | **param** (agent-selected) | an existing file identity the agent picks per call, sent in `arguments` | relay channel routing, plugin principle 3 guard, per-file index / change-feed buffers |
| `sessionId` | **header** (platform, hook-injected — **reserved, agent never sets**) | the Claude Code `session_id`, injected into each call's `arguments` by a `PreToolUse` hook (see Sourcing) | the change-feed **count-file path** ([[figma-bridge/docs/specs/change-feed|change-feed.md]]); per-agent status identity **when no `agentId`** (top-level agent) |
| `agentId` | **header** (platform, hook-injected — **reserved, agent never sets**) | the Claude Code `agent_id`, injected by the **same** `PreToolUse` hook alongside `sessionId`; **present only for subagent-originated calls** — absent for the top-level agent | per-agent status identity (a subagent's row key) — consumer owns the keying policy |
| `agentType` | **header** (platform, hook-injected — **reserved, agent never sets**) | the Claude Code `agent_type` (e.g. `"Explore"`), injected by the same hook alongside `agentId`; same subagent-only presence | default display label for a per-agent status row |
| `requestId` | **header** (server) | `genId('cmd')`, per request — the correlation id | request↔reply correlation (the pending map) |

#### Connection-level — established once, **never** per-request

Serves intent 9 and [[figma-bridge/docs/specs/version-handshake|version-handshake.md]] intent 4.

| Field | Where it lives |
|---|---|
| `appVersion` | The **principle 2 handshake** at register. The comparison is on major.minor. A skew fails the connection loudly. See [[figma-bridge/docs/specs/version-handshake]]. Not a per-request header. |
| `epoch` | A plugin **connection nonce**, minted on each `register`/reconnect and **compared for equality only**; published on the `register` frame *and* on every push frame's `meta`. Defined below. |
| `channel` | Derived from `fileKey` (`file-<fileKey>`, or a random session channel for unsaved files); the relay's transport routing layer, not agent-facing. |

### The wire envelope

Serves intents 6, 7, 10 and 11. The principle 3 guard and the push identity serve
[[figma-bridge/docs/specs/overview|overview.md]] intents 6 and 8.

`CommandMessage` carries a `meta` block:

```
// command  (server → plugin)
{ command, params, meta: { fileKey, sessionId, agentId?, agentType?, requestId } }

// reply     (plugin → server)   — correlation only
{ meta: { requestId }, result | error }

// push      (plugin → server, unsolicited; e.g. change-feed document_changed)
{ command, params, meta: { fileKey, epoch, seq } }
```

- `packages/shared/src/ws-schemas.ts`'s `metaSchema` is the enforcing definition of this header.
  The relay parses every frame and broadcasts the parsed object again. Consider a `meta` field that
  this spec describes and that schema does not enumerate. The relay drops that field in transit with
  no warning, and the field does not exist on the wire. The shapes above and that schema therefore
  change together. The relay forwards `params` whole, and `params` is a free record, so a body field
  needs no schema change.
- The Figma plugin reads `meta.fileKey` for its **principle 3 identity guard**. That guard refuses a command whose `meta.fileKey` ≠ its own `figma.fileKey`.
- The wrapper moves the identity fields out of the forwarded `params` and into `meta`. Those
  fields are `fileKey`, `sessionId` and, when present, `agentId` and `agentType`. Each field appears
  once, so an agent-set `params.fileKey` can never diverge from `meta.fileKey`.
- `requestId` correlates a reply to its command. The server keys the pending map by `requestId`. The
  reply carries it as `meta.requestId`, not as a flat frame `id`. Both sides adopt that shape
  atomically, and the principle 2 handshake guards the skew.
- On a push, `meta.fileKey` carries the addressable file identity, the `synthKey`. The `synthKey`
  is `fileKey` when the file is saved. It is the Figma plugin's `channel` when the file is not saved.
  [[figma-bridge/docs/specs/overview|overview.md]] defines it. `meta.fileKey` does not carry raw
  `figma.fileKey`, which is `null` for an unsaved file. Because only the Figma plugin's **UI iframe**
  knows its channel, the UI iframe stamps a push's `meta`. The Figma plugin's sandbox posts the body
  to the UI iframe, and the sandbox never needs the identity.
- `meta.seq` is a per-connection monotonic frame counter. Only a push carries it. It starts at
  `0` on a connection's first frame, and it increments by one per frame. A consumer that sees a `seq`
  beyond the next expected value therefore knows the relay dropped a frame. `meta.seq` is scoped to
  one `epoch`. A `seq` that restarts at `0` alongside a new `epoch` is a reconnect, not a loss. A
  command and a reply do not carry it.
- A push carries no `sessionId`, no `agentId`, no `agentType` and no `requestId`. A push is
  unsolicited, with no correlation. The relay also broadcasts it to every channel member, so a
  single frame-level sender identity would be meaningless. A consumer that needs to tell its own
  writes from a user's writes cannot read the identity from the frame (see
  [[figma-bridge/docs/specs/change-feed|change-feed.md]]).

### `fileKey` — the one param

Serves intent 1 and [[figma-bridge/docs/specs/overview|overview.md]] intent 5.

`fileKey` is a **choice the agent makes**. When two files are open, the agent picks one of them.
`fileKey` must therefore enter through the tool's `arguments`. In MCP the model only controls a tool's
arguments, never transport `_meta`. Under concurrent multi-file work there is no coherent "current
file" to default to, so per-call is the correct model. The reason is principle 3 policy. See
[[figma-bridge/docs/specs/overview|overview.md]]. A shared `fileTargetParamsSchema` mixin carries
`fileKey`. The tool-surface migration defines that mixin. See
[[figma-bridge/docs/specs/tool-surface|tool-surface.md]]. Every **file-addressed** tool schema spreads
that mixin, so "required" is one definition, not one definition per tool. The session and transport
tools are exceptions. `connect({fileKey?})` is discovery, and `status()` takes no file. Both address
the connection, not a per-call file.

### `sessionId` — the hook-injected header, and how the server gets it

Serves intents 1, 2 and 4. The hook serves
[[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]] intent 6. The Fallback serves
[[figma-bridge/docs/specs/change-feed|change-feed.md]] intents 13 and 16.

`sessionId` is the **Claude Code `session_id`**. It is the sender identity the change feed uses. It
exists so that the server and the presence hook agree on a per-session count file. It is ambient
platform identity, and the agent never authors it. One sourcing constraint shapes this design:

- Hooks receive `session_id` natively, in stdin JSON. The value is stable across the session.
- MCP servers do NOT. A spawned stdio server reads only `CLAUDE_PROJECT_DIR`.

Mechanism: a **`PreToolUse` hook** can rewrite a call's arguments via
`hookSpecificOutput.updatedInput`, and the change propagates to MCP tools. The Claude Code plugin's
`hooks.json` supports `PreToolUse` with a matcher. So:

- A `PreToolUse` hook injects its native `session_id` into each call's arguments. A matcher scopes
  that hook to the figma-bridge MCP tools, in both install namespaces. Those namespaces are
  `mcp__figma-bridge__*` in dev and `mcp__plugin_figma-agent-bridge_figma-agent-bridge__*` under the
  Claude Code plugin's install. The server reads `sessionId` directly from the call. There is no
  handoff file, no `SessionStart` dance and no "which session is this" correlation. The id is tied to
  the one session that makes the call, because the id is that call's own id.
- It is a **header, not a param**. The hook authors it. It travels in the arguments channel only
  because that is the one channel `PreToolUse` can inject into. The wrapper lifts it into the
  `meta` that the server sends to the Figma plugin. The mixin declares it as a **reserved** field,
  marked `server-managed — do not set`. The field is present so that the injected value validates.
  It is not advertised for the model to author.

**Trust rule (security). The injection is untrusted unless it comes from the hook:**

- The hook MUST forcibly overwrite any pre-existing value. It returns
  `updatedInput: { …args, sessionId }` with `sessionId` written last. `{ sessionId, …args }` lets
  the agent value win, and that order is forbidden. The key order is a security rule, not an
  incidental detail.
- The server cannot structurally tell a hook-injected `sessionId` from an agent-supplied one. It
  therefore keys on **presence, not provenance**. It uses whatever `sessionId` arrives. When it has
  never received one, it degrades (the Fallback). The hook forcibly overwrites the value when the
  hook is present. On the hardened path the arriving value is therefore the hook's own. One residual
  case stays: the hook is absent and the agent supplies a stray value. That case is a benign
  **count-file misroute**. It is a missed nudge or a false nudge. It is never a data hazard. It
  selects only a count-file path, and grants no access.
- This next rule is defense-in-depth, and it is a requirement rather than an option. The server is
  1:1 with a CC session, so it SHALL remember the first injected `sessionId`. The first non-empty
  value wins for the life of the process. It SHALL then ignore the arguments field for its own
  writes. The rule is required because the server writes the change-feed's count mirror on a push. A
  push carries no `sessionId` at all, so a per-call read would never evaluate on that write path
  ([[figma-bridge/docs/specs/change-feed|change-feed.md]]). The Figma plugin still receives
  `sessionId` per command in `meta`, and it does not need `sessionId` to attribute a change. Its
  self-write filter drops every change that the Figma plugin caused, without consulting `sessionId`.

**Fallback (documented, not silent, principle 10):** there are two sub-cases, because a missing count file
reads as `0`. A consumer of the count file must never mistake that `0` for a "quiet turn".

1. **Whole hook bundle absent** (no `PreToolUse` and no `UserPromptSubmit`). There is no `sessionId`
   and no presence block at all. The count file is moot, and the agent receives no proactive change
   signal.
2. **No `sessionId` ever received** (`PreToolUse` absent, `UserPromptSubmit` present). The server
   keys the degrade on presence. When it has never received a `sessionId`, it writes an explicit
   **unattributed signal**. The presence hook reads that signal as "nudge unconditionally".
   The degrade is never a silent zero. The condition is "never received", not "this call carries
   none". A push carries no `sessionId`, so the per-call phrasing would fire on every write.
   [[figma-bridge/docs/specs/change-feed|change-feed.md]] owns the mechanism, which is a
   session-agnostic sentinel. This spec fixes the requirement: the degrade is never a silent
   never-on. A stray agent-supplied `sessionId` with the hook absent routes to a wrong count file
   instead of the sentinel. That is the benign misroute the Trust rule names.

### `agentId` / `agentType` — the per-agent identity headers

Serves intents 2, 3 and 5. The key rule serves
[[figma-bridge/docs/specs/status-monitor|status-monitor.md]] intent 5.

`agentId` is the **Claude Code `agent_id`**. `agentType` is its **`agent_type`**, such as
`"Explore"`. Together they name which agent within a session is asking. `sessionId` alone cannot
provide that granularity, because a session's subagents all share its `session_id`. Only
`agent_id` distinguishes them. Like `sessionId`, they are ambient platform identity, and the agent
never authors them.

- **Same hook, same channel.** The same `PreToolUse` hook that injects `sessionId` also injects
  them. It reads them from its native stdin (`agent_id`, `agent_type`). It writes them into the
  call's `arguments` via `updatedInput`. The wrapper then lifts them into `meta`. They are
  **reserved** mixin fields, marked `server-managed — do not set`. They are present so that an
  injected value validates.
- **Subagent-only presence.** `agent_id` and `agent_type` appear only when the call originates
  inside a subagent, or inside an `--agent` session. For the **top-level agent** both are absent.
  This is by design, not a gap. The top-level agent's per-agent identity simply is its `sessionId`.
- **Why the same `PreToolUse` hook, not `SessionStart` or `SubagentStart`.** The value must reach the
  MCP server inside the call's arguments. An MCP server receives neither `session_id` nor `agent_id`
  natively. Only `PreToolUse`'s `updatedInput` can rewrite per-call arguments. `SessionStart` fires
  once per session, and it cannot attribute an individual subagent's call. `SubagentStart` knows the
  `agent_id`, but it is not a tool event and cannot inject arguments. So one
  `PreToolUse` hook stamps all three identity fields. There is no `SessionStart` dance, and no manual
  id threaded through a subagent prompt.

**Identity resolution. The mechanism is here, and the keying and lifecycle policy is the
consumer's.** A per-agent consumer resolves an agent's stable key as **`agentId ?? sessionId`**. A
subagent therefore resolves to its `agentId`, and the top-level agent resolves to its `sessionId`.
The consumer uses `agentType` as the default display label. The injected `agentId` is the platform's
canonical subagent id. It therefore matches the `agent_id` that the `SubagentStart` and
`SubagentStop` lifecycle hooks report. A consumer can therefore register and clear a per-agent entry
against the same key, with no id-mapping table. The consumer's own spec owns how that consumer
keys, labels, expires or renders per-agent state. That spec also owns any fallback for an absent
hook. This spec owns only that the headers exist, and how they ride the wire.

**Trust rule (extends `sessionId`'s).** The hook injects `agentId` and `agentType` last in the
same `updatedInput`, and forcibly overwrites any agent-supplied value. Exactly one `PreToolUse` hook
may own this write. Parallel `PreToolUse` hooks that each rewrite `updatedInput` race each other, and
the last writer wins in a non-deterministic order. The identity injection is therefore a single hook,
and it is never split across two.

### `requestId` — the server header

Serves intent 8.

The server mints `genId('cmd')` per `sendCommand`. That is the correlation id the frame carries. It
is globally unique across channels. It is a nanoid, and never a per-channel counter. The server keys
the pending map by that id alone, so the id must stay global. It is for correlation only,
and the agent never sees it. The reply echoes it as `meta.requestId`.

### `epoch` — the connection nonce

Serves intent 9.

`epoch` names **one Figma plugin connection**. The Figma plugin's **UI iframe** mints it with
`genId('epoch')` ([[figma-bridge/docs/specs/id-generation|id-generation.md]], random family) on each
`register` or reconnect. The UI iframe holds it for the life of that socket. The UI iframe owns it
because it is the side that knows when its own connection is new. It is also the only side that can
stamp it on a frame. `epoch` is not the relay's `connectedAt`. The relay mints `connectedAt` on its own side,
and never delivers it to the Figma plugin. A Figma plugin therefore cannot carry it.

The Figma plugin publishes it on two paths, and both paths are needed:

- **On the `register` frame.** The relay's channel registry stores it, and `GET /channels` reports it
  as a `ChannelInfo` field ([[figma-bridge/docs/specs/overview|overview.md]]). A member that joins a
  channel after the Figma plugin registered can read this path. The relay does not replay, so a late
  joiner never receives that connection's earlier frames.
- **On every push frame's `meta`.** A member that already receives frames therefore observes a change
  in-band, with no polling.

A consumer compares it for equality only. No consumer orders it, parses it, or treats it as a clock.
When a value differs from the one a consumer holds, the connection is not the connection that
value came from. [[figma-bridge/docs/specs/change-feed|change-feed.md]] owns what a mismatch means
for a consumer's own state. This spec owns that `epoch` exists, where the UI iframe mints it, and
where it rides.

### How the pieces meet

Serves intents 1, 2 and 7.

```mermaid
flowchart TB
    A["agent → arguments\n{ fileKey, …businessArgs }"] --> HK
    HK["PreToolUse hook (figma-bridge MCP tools, dev + plugin namespaces)\ninjects session_id (+ agent_id/agent_type when subagent) LAST (overwrites)"] --> SRV
    subgraph SRV["MCP server"]
        R["read fileKey (param) + sessionId (+ agentId/agentType if present) — reserved, hook-set"]
        Q["stamp requestId (genId cmd)"]
        RF["requireFile(fileKey) → scoped client"]
        M["MOVE fileKey/sessionId (+ agentId/agentType if present) into meta"]
    end
    SRV --> P["plugin: read meta.fileKey (principle 3 guard), execute"]
```

A handler never touches addressing or identity. The wrapper reads them and scopes the client.

### Design constraints

Serves intents 1 and 2.

- MCP model controls only `arguments`. The model cannot set transport `_meta`. An agent-chosen
  value, such as the file target, must therefore be a schema param. An ambient value is a header.
- MCP servers read no session id and no agent id from Claude Code. They read only
  `CLAUDE_PROJECT_DIR`. The CC `session_id` reaches the server through a single `PreToolUse` hook
  that injects it into the call. For a subagent call, `agent_id` and `agent_type` reach the server
  the same way. The hook uses `updatedInput`, which propagates to MCP tools. There is no file and no
  correlation. A `SessionStart` or `SubagentStart` hook cannot substitute. Neither one can rewrite a
  per-call argument, which is the only channel that reaches an MCP tool.
- Reuse the existing store root. `~/.figma-agent-bridge/` is the project's shared per-user root,
  not a server-private one. The server keeps its own state under that root: `component-index/`,
  `feedbacks/` and the change-feed `changes/`. The presence hook's state (`hook/`,
  [[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]]) stays under the same root. So does
  the Figma plugin payload (`versions/`, `figma-plugin/`,
  [[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]] §5.1). Whatever this spec persists joins
  them under that root. Each owner keeps to its own subdirectory, and this spec adds no new storage
  convention.

## Acceptance criteria

Run each command from the repository root. Each command passes when it exits 0.

- [ ] `bun test test/identity-hook.test.ts` (intents 1, 2 and 5).
- [ ] `bun test test/plugin-config.test.ts -t 'PreToolUse identity hook'` (intent 3).
- [ ] `(cd packages/server && bun test test/change-feed/session-identity.test.ts)` (intent 4).
- [ ] `(cd packages/server && bun test test/tools/with-file.test.ts -t 'strips fileKey|LATCHES|lifts sessionId')` (intents 4 and 7).
- [ ] `(cd packages/shared && bun test test/ws-schemas.test.ts -t 'meta envelope')` (intents 6 and 9).
- [ ] `(cd packages/server && bun test test/figma-client.test.ts -t 'stamps meta|notify pushes carry no meta.requestId')` (intents 8 and 11).
- [ ] `(cd packages/server && bun test test/change-feed/feed.test.ts -t 'seq')` (intent 10).
- [ ] `(cd packages/server && bun test test/tools/document-changed.test.ts)` (intents 9 and 10).
