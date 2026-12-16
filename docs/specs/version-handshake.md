---
title: Version / Protocol Handshake — Design Spec
created: 2026-07-07T22:00:00+08:00
tags:
  - figma-bridge
  - spec
  - protocol
  - handshake
  - connection
type: spec
related:
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/specs/claude-plugin]]"
  - "[[figma-bridge/docs/specs/status-monitor]]"
  - "[[figma-bridge/docs/specs/change-feed]]"
---

# Version / Protocol Handshake

## Requirements

### Purpose

The handshake detects a version or protocol mismatch between the Figma plugin and the server at
connect time. It then fails fast with an actionable message. The message names both versions.
Without the handshake, drift fails silently.

### Intent
1. At connect, the server must compare the app version of the Figma plugin with its own on major
   and minor only. A patch difference must proceed, and a major or minor difference must fail as a
   mismatch.
2. A mismatch report must name both values, and it must never name a side as the stale one. This
   applies to the version error and to the build-skew note.
3. Every path that can discover a skewed Figma plugin must run the same compare. Each later
   file-addressed tool call must refuse with the same message until the skew is resolved.
4. The app version must ride the register handshake once per connection. It must never be a
   per-request header.
5. On a skew, the server must send a `version-mismatch` frame to the Figma plugin of that channel,
   so that the panel can show the skew. A matching connect must send no frame.
6. The server must report when the two halves of a connected pair come from different builds, a
   fact that the version cannot carry.
7. The build check must stay advisory. It must never refuse a connect, and it must never block a
   tool call.
8. The handshake must only detect and instruct. It must never update either side.

## Design

This handshake is a standalone feature. The Claude Code plugin milestone
([[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]]) assumes it, and it only specializes
it (the mismatch UX). This spec defines a real version check. The Figma-plugin panel reports the
skew this handshake detects, visually, as a banner.
[[figma-bridge/docs/specs/status-monitor|status-monitor.md]] owns the banner's rendering and
precedence. This spec owns the compare and the wire frame that feeds the banner.

Serves intents 1, 2, 3 and 4.

- **App semver, per [[figma-bridge/docs/principles|principle 2]].** Each side reports its app version
  (`APP_VERSION`, the root `package.json` semver, frozen into the build). A breaking change bumps
  the minor. A patch is non-breaking. There is no separate protocol-version constant.
- **Who moves the number: only CI.** This bullet serves
  [[figma-bridge/docs/specs/dev-ops|dev-ops.md]] MM1. Every "bumps the minor (principle 2)" statement in
  this spec names the release label the change demands: `release:minor` on the release pull
  request that ships it. It is not an instruction to edit a manifest. Only CI bumps the versions
  ([[figma-bridge/docs/specs/dev-ops|dev-ops.md]] §6.5): the pipeline computes the number from
  the label and stamps it at release. No agent commits a version change. Exception for tests: an
  agent may set a version field in the working tree to run a test (for example, to force a
  handshake mismatch). The change stays uncommitted. The agent reverts it when the test ends.
  `appVersion` is connection-level. The Figma plugin reports it once in the register handshake,
  and the server compares major and minor. It is not a per-request header. The per-request
  `meta` block is the contrast, and
  [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] owns it.
- The Figma plugin reports it on register. `registerMessageSchema`
  (`packages/shared/src/ws-schemas.ts`) carries `version: string`. The Figma plugin sends its
  `APP_VERSION` on join/register.
- The server compares on connect. The `connect` handler reads the reported version. It
  compares that version to its own `APP_VERSION` on major and minor only, and it ignores the
  patch. `status` also reports the outcome. In the auto-join model the compare and the send have
  one chokepoint set: `requireFile` plus the two `connect` branches. `requireFile` is the principle 2 gate
  that every file-addressed tool call passes. The two branches are explicit-channel and
  resolved-target. There is no single manual connect handler. Every path that can discover a
  skewed Figma plugin runs the same compare and sends the same frame.
- **Mismatch → actionable error.** The error names the MISMATCH, never a stale side:
  `Figma plugin version 'X' is incompatible with server version 'Y' (major.minor mismatch). Update whichever side was not rebuilt — version order is not build recency, so the lower number can be the newer build after a renumber.`
  Subsequent tool calls short-circuit with the same message until someone resolves the skew. The
  message must not infer which side is stale from the two numbers. A version renumber can make
  the lower number the newer build. Two version strings prove that the sides disagree. Nothing in
  a number records its build time. The person who runs both sides knows which one they last
  rebuilt, so the message hands them that question.
- **Model:** a major.minor match of the app semver (principle 2). A patch difference does not trip it. A
  minor or major difference does trip it, and that difference is a breaking change. The two
  versions differ only when the sides are built from different releases, because each build
  freezes its version. A Figma plugin and a server from the same build therefore always match.

### The build fingerprint — the fact the version cannot carry (I62)

Serves intents 2, 6 and 7.

- **Why a second field exists at all.** Only CI moves the version, so every DEV build of both
  sides stamps the same string. A same-version pair therefore proves nothing about whether the
  two halves came from one build. A stale installed Figma plugin bundle passes this handshake. It
  can then answer reads with data that is wrong rather than absent. A read that is confidently
  wrong is worse than one that fails (principle 10), and the version cannot see it.
- **What it is.** The **build identity** is a stamp that the bundler puts on each bundle it
  builds: `<short-sha>[+]@<UTC minute>`. A `+` means the tree was dirty. One script computes it
  (`scripts/build-id.sh`). The Figma plugin's two vite configs and the server bundle's
  `bun build` all stamp that one value. One `bun run build` therefore puts one id on both halves.
  A pair whose ids disagree is a pair from two different builds. A bundle that never passed
  through a build reports `'source'`.
- **Where it rides.** `registerMessageSchema` gains **`build?: string`**. The field is optional,
  so an older Figma plugin still registers. The relay stays semantics-free. It stores the value
  on the channel registry entry and gains no comparison (principle 1). The relay does not inherit the
  value from a previous registration. A re-register is a new Figma plugin connection. If the
  relay carried the old id forward, it would report a fresh install under the id of the bundle it
  replaced.
- **Which bundle's id.** The id is the **sandbox** (`code.js`) bundle's id. The UI sends it
  on register. The code bundle is the half that answers every command. A stale `code.js` can sit
  beside a fresh `ui.html`. The half that returns the wrong reads is therefore the half whose id
  must reach the registry.
- **How it is compared: ADVISORILY, always.** The server reports `buildSkew` on `connect` and
  `status` (`joined[].build` + `joined[].serverBuild`, `available[].build`, and a `buildSkew`
  note only when there is one). It never refuses. `requireFile` does not consult it, and it
  blocks no tool call. Dev iterates fast, and a half-rebuilt pair is a normal minute of work. A
  bridge that refused would be unusable exactly when dev changes it. The version handshake keeps
  its `INCOMPATIBLE` refusal. The build fingerprint only adds what the version cannot say.
- **When it says nothing.** The comparison says nothing when the two ids agree. It says nothing
  when either side reports `'source'`, which means a working tree that passed through no build.
  There is then nothing to compare, and a warning every dev turn would train the reader to ignore
  it. It says nothing when the Figma plugin reports no build at all, because it predates the
  stamp. Like the version message,
  the note names both stamps and names neither side as the stale one. Which half is behind is not
  knowable from the ids.
- **What it does not cover.** A server run from the working tree (`bun run packages/server/…`)
  reports `'source'`. This comparison cannot see it, by design. The stale **tree-runner** family
  is the install guard's job. `scripts/install-local.sh` lists live server processes older than
  the bundle it just wrote (dev-ops.md).

### Wire contract & layer alignment (principle 1)

Serves intents 4 and 5.

- `registerMessageSchema` gains `version: string` (the sender's `APP_VERSION` semver). The relay
  stays semantics-free. It only routes and stores the value, and it gains no version logic (principle 1).
  The server owns the comparison (major.minor, per principle 2).
- The comparison is one-way, and the server is the reference. `connect` and `status` report it.
- Tool names and commands are unaffected. This handshake rides the existing register/connect
  path.
- Per-file channels extend this same schema. The
  [[figma-bridge/docs/specs/overview|per-file channel]] change adds **`fileKey`** to
  `registerMessageSchema`. It also adds a **`meta.fileKey`** to the command envelope, the principle 3
  identity guard. [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] owns the
  `meta` envelope. That change is a breaking wire change, so it bumps the minor (principle 2). It trips
  this handshake when the Figma plugin and the server hold mixed versions. The **`meta{}`
  wrapping itself** generalizes the old flat `targetFileKey` into a `meta` block. It is likewise
  a breaking wire change, so it too takes a minor bump (principle 2). The relay stays semantics-free. It
  stores `fileKey` in the availability registry but gains no logic (principle 1). The server owns
  targeting and the compare.
- The change-feed push frame extends it again. The
  [[figma-bridge/docs/specs/change-feed|change feed]] moves the push's file identity out of
  `params.fileId` into **`meta.fileKey`**. It adds **`meta.epoch`** and **`meta.seq`** to the
  envelope and **`params.indexStale`** to the push body. It also adds **`epoch`** to
  `registerMessageSchema`. These are the same class of breaking wire change as the `meta{}`
  wrapping and the per-file-channel additions above. This change too bumps the minor (principle 2). It
  trips this handshake when the Figma plugin and the server hold mixed versions. Both sides adopt
  the new push shape atomically. The relay still only routes it (principle 1).
- The change-feed push frame extends once more, for attribution and runs. The push body gains
  **`params.writers[]`**, the per-frame table of the sessions its records are attributed to. Each
  record gains the **`by`** and **`rf`** bitmasks that index into that table. Each record also
  gains the final values **`set`**, the **`pg`** and **`fr`** locator, and the **`merged`** flag.
  The last addition is the rule that one record is one RUN, not one id. `params.changes[]` is
  therefore ordered, and for a given id that order is the run order. All of it rides `params`,
  which the relay forwards whole. `metaSchema` gains nothing, so the allow-list is untouched. It
  is a coordinated change, not an optional extra field, and it bumps the minor (principle 2). A peer that
  ignores the masks does not merely lose an enrichment. It keeps its own writes and reports them
  to itself as foreign. That count never returns to zero. It is tolerable as a transient and
  wrong as a steady state. This handshake keeps it a transient. The file gate refuses the skew
  with `INCOMPATIBLE` before it can settle.
- On skew, the server sends a `version-mismatch` frame. The Figma plugin can then report the
  skew visually. The banner does that, and
  [[figma-bridge/docs/specs/status-monitor|status-monitor.md]] owns it. The server sends
  `{ channel, plugin, server }` to the relay. The relay routes `{ plugin, server }` to the
  Figma plugin. The relay removes the `channel` before it forwards the frame. This is the same
  server to Figma plugin precedent as `agent-status`. The relay routes by `channel` and never
  interprets or stores the frame (principle 1). The server owns both the compare (`protocolMismatch`) and
  the send.

```mermaid
flowchart LR
    S["server\n(protocolMismatch compare)"] -->|"version-mismatch\n{ channel, plugin, server }"| R["relay\n(routes by channel, stores nothing)"]
    R -->|"version-mismatch\n{ plugin, server }"| P["plugin panel\n(banner, see status-monitor.md)"]
```

### Relationship to the plugin milestone

Serves intents 5 and 8. The banner serves
[[figma-bridge/docs/specs/status-monitor|status-monitor.md]] intent 2.

This handshake is self-contained. The Claude Code plugin milestone
([[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]]) stays decoupled from it. It does not
spec this mechanism, and it does not depend on it. Its only version touch-point is a small
diagnosis / response skill. When this handshake reports a mismatch, that skill guides the user
through the fix. One fix updates the Claude Code plugin and re-runs `figma-setup`, which replaces
the Figma payload's contents at its stable path. Figma then loads the new code with no re-import
(§5.1 there). The other fix diagnoses a stale server. A re-import repairs a payload directory that
the user moved or deleted. It is never the remedy for a version skew.

Separately, the Figma-plugin panel itself reports the skew through a banner, visually and
immediately, with no skill needed. The banner is a red dot, a bold "Version mismatch", and one sentence that names
both versions inline. The banner pre-empts the roster, and it is a peer to a "Bridge
offline" fallback. It self-clears once a (re)connect reports a matching `major.minor`.
[[figma-bridge/docs/specs/status-monitor|status-monitor.md]] owns the banner's rendering and
precedence. The banner consumes the `version-mismatch` frame that this spec defines.

The version compare (major.minor), the wire change, and the actionable error all live here. The
Figma plugin only responds, visually through the banner. The Claude Code plugin milestone only
responds through its diagnosis skill.

### Out of scope

Serves intent 8.

- Auto-updating either side. The handshake only detects and instructs.
- The distribution UX for the Figma plugin (the compiled-in version, and how the Figma payload is
  materialised and refreshed in place). This is the Claude Code plugin milestone's specialization
  ([[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]] §5.1).

## Acceptance criteria

- [ ] **Unit.** The same `major.minor` proceeds. A patch-only difference also proceeds, because it
  is not a break. A minor or major difference returns the actionable error on `connect` and
  `status`.
- [ ] **Relay schema.** Check that `version` is present and validated on the `register` message.
- [ ] **Mock fidelity.** The mock Figma plugin (`packages/server/test/mocks/mock-plugin.ts`)
  reports the same `APP_VERSION` by default. Check it, so the test catches drift between the
  server, the Figma plugin and the mock (mock-fidelity rule).
- [ ] **Send + route.** A skewed connect makes the server send a `version-mismatch` frame. A
  matching connect sends none. The relay routes the frame to the channel's other members and
  stores nothing. The shared schema validates both the `{ channel, plugin, server }` and
  `{ plugin, server }` shapes. It refuses a frame that misses a required field.
