---
title: "Plugin Presence"
created: 2026-07-10T15:40:00+08:00
tags:
  - figma-bridge
  - specs
  - presence
  - liveness
  - availability
  - hook
type: spec
related:
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/specs/change-feed]]"
  - "[[figma-bridge/docs/specs/version-handshake]]"
  - "[[figma-bridge/docs/specs/request-envelope]]"
  - "[[figma-bridge/docs/specs/connection-liveness]]"
  - "[[figma-bridge/docs/specs/claude-plugin]]"
  - "[[figma-bridge/docs/principles]]"
---

# Plugin Presence

## Requirements

### Purpose
This spec obeys [[figma-bridge/docs/principles|the principles]]. Like the Change Feed it spans
layers. The enriched **availability registry** is **bridge**: **principle 1** uniform transport, **principle 3**
per-file identity. The **plugin-layer** `UserPromptSubmit` hook injects the always-on status block.
The plugin layer holds the opinion (**principle 14**), "know the plugin/file state before you act".
[[figma-bridge/docs/specs/overview|overview.md]] owns the availability registry itself. This spec
defines the presence enrichment and the injected block that consume it.

### Intent
1. At the start of each turn, a `UserPromptSubmit` hook must inject the YAML status block. It must
   inject the block also when nothing changed and when no file is online.
2. Presence must stay a best-effort hint. The loud failures `DISCONNECTED`, `INCOMPATIBLE` and
   `WRONG_FILE` must remain the guards, and the block never replaces them.
3. For each online file, the block must report its name, its `fileKey`, the version of its Figma
   plugin, the current page of the user and the count of selected nodes.
4. The block must never carry change records. `pull_changes` returns them.
5. A file that went offline since the previous turn must appear in `recently_offline` for exactly
   one turn, with its name and its pending-edit count.
6. The baseline of the online files must outlive an update of the Claude Code plugin, so the hook
   must never keep it inside the install directory of the Claude Code plugin.
7. When the relay is unreachable, the block must report `relay: unreachable` with an empty
   `online` list. It must omit `recently_offline` and keep the baseline unchanged.
8. The hook and the server must resolve the same count-file path for each file and session: the
   same `$FIGMA_BRIDGE_CHANGES_DIR` setting and the same sanitizer result.
9. An unreadable or malformed count file or baseline must read as no signal. It must never stop
   the hook.
10. The relay must never infer presence from traffic. The Figma plugin must report `currentPage`
    and `selected` about itself.
11. A presence refresh must never change the connection-level fields (`epoch`, `connectedAt`,
    `version`), so that navigation never breaks the Change Feed baseline.
12. A clean close of the Figma plugin must remove the file from `/channels` before the next turn.
13. `status()` must read the registry whether or not this server joined a file. Its reply must
    keep "this server joined nothing" apart from "no file is open", and name a next step that
    works.
14. Presence must be global: `/channels` lists each file with a live Figma plugin, and the
    registry is never keyed by session.
15. The block must never report version skew. The loud `INCOMPATIBLE` failure reports it on first
    use.

## Design

### Overview

Serves intents 1 and 2.

An agent perceives state only when it calls a tool. So between turns it is blind to the Figma plugin
and the file. A file the user closed still looks addressable. A file on a skewed Figma plugin looks
usable. The agent discovers the truth only through a call that fails.
Plugin Presence makes the agent passively aware of the status of the Figma plugin and the file at the
start of every turn. A `UserPromptSubmit` hook injects a compact **always-on YAML status block**. The
block reports which files are online. It reports where the user is in each one. It reports whether
any file just went offline. It reports how many user edits are pending per file.

The block combines two reads:

- **Presence.** The hook reads the relay's **availability registry** over HTTP at `GET /channels`.
  That read also tells the hook which `fileKey`s need a pending-edit count.
- **Pending edits.** The hook reads the per-file change count and the state of the baseline it was
  counted against. Both values come from the Change Feed's on-disk count mirror
  ([[figma-bridge/docs/specs/change-feed|change-feed.md]]).

Presence is a **hint, not a guarantee (principle 10).** The registry can briefly list a Figma plugin that
crashed. The registry keeps that entry until the heartbeat reaps it. Presence is only as fresh as the
last turn. The loud failures remain the ultimate guards. `DISCONNECTED` means no Figma plugin for
this file. `INCOMPATIBLE` means version skew. `WRONG_FILE` means an unavailable target: ASK, never
guess (**principle 3**). Presence makes those failures rare and lets the agent re-plan proactively. Presence
does not replace them.

### Scope

Serves intents 4 and 15.

**Covers:** the presence fields on the availability registry, the `presence` and `leave` frames, and
the `UserPromptSubmit` hook. It also covers the block's YAML contract and the `recently_offline`
one-turn transition. The presence fields are a per-file current page and a selection count. The Figma
plugin pushes the `presence` frame to refresh them. The Figma plugin pushes the `leave` frame on a
clean close. The hook injects the always-on status block.

**Does not cover:**
- **The availability registry's existence, identity fields, and removal lifecycle.** The identity
  fields are `channel`, `fileName`, `fileKey`, `connectedAt` and `epoch`. The registry adds an entry
  on `register`. The registry removes an entry on `leave`, on `close` and on a missed heartbeat.
  [[figma-bridge/docs/specs/overview|overview.md]] owns all of that. This spec adds the presence
  fields and the frames the Figma plugin pushes to feed them.
- **The change records themselves.** A record names which node changed, and how it changed.
  [[figma-bridge/docs/specs/change-feed|change-feed.md]] owns them, and `pull_changes` returns them.
  This spec reports only the count and its baseline state, `pending_edits` and
  `pending_edits_state`. It never reports the records.
- **On-demand status reads.** `status()` stays the view the agent reads on demand over the same
  availability data ([[figma-bridge/docs/specs/tool-surface|tool-surface.md]]). The block is its
  passive, turn-start counterpart. See Relationship to `status()`.
- **Version-skew detection and pre-flagging.**
  [[figma-bridge/docs/specs/version-handshake|version-handshake.md]] owns the compare. The server
  owns it. The block does not render skew. The hook cannot run that compare. The loud
  `INCOMPATIBLE` failure reports an incompatible Figma plugin on first use, and no block field
  reports it.

### Three-layer placement

Serves intents 1 and 10.

| Layer | Responsibility here |
|---|---|
| **Bridge** | The Figma plugin reports `currentPage` and `selected` about itself. The `register` frame carries the initial values. A dedicated `presence` frame refreshes them (**principle 1**). The relay stores both fields and parses no traffic. A clean-close `leave` frame removes the entry promptly. The bridge carries facts faithfully and interprets nothing. |
| **Tool** | None new. The block reuses the relay's `GET /channels` and the Change Feed's count mirror. `status()` already reports the same availability on demand. |
| **Plugin** | The `UserPromptSubmit` hook reads both sources and injects the always-on block. The opinion is that the agent should know the state of the Figma plugin and the file before it acts (**principle 14**). The figma skill that reads the block holds the "pull before acting" directive. The payload does not hold it. |

### The status block

Serves intents 1, 3 and 5. The pending-edit fields serve docs/specs/change-feed.md intent 13.

The hook writes one YAML document to stdout. Claude Code injects that text as turn-start context
(`additionalContext`). The hook injects the block every turn. Presence is passive awareness the agent
should have before it acts. So the block carries the current state even when nothing changed. The
hook still injects a block when Figma is fully idle. An empty `online` list is itself the awareness.

```yaml
# figma_bridge — injected every turn (UserPromptSubmit). Passive status, not from the user.
figma_bridge:
  relay: connected                 # or: unreachable  (then online: [])
  online:                          # files with a live plugin now
    - name: Design A
      fileKey: fk-a
      version: "0.2.0"
      current_page: "Icons"        # where the user is now
      selected: 2                  # count of nodes selected now
      pending_edits: 3             # user node/style edits since your last pull_changes
      pending_edits_state: gap     # only when the baseline is not ok (no_baseline | gap)
    - name: "(unsaved)"
      fileKey: sess-9f2c8d…        # unsaved file → fileKey is the channel (synthKey)
      version: "0.2.0"
      current_page: "Page 1"
      selected: 0
      pending_edits: 0             # 0 and no state field → baseline intact, no user edits
  recently_offline:                # online the previous turn, gone now — calls fail DISCONNECTED
    - name: Mockups
      fileKey: fk-c
      pending_edits: 5             # captured before it went offline; still drainable
```

#### Field sourcing

Serves intents 3 and 5, and docs/specs/change-feed.md intent 13.

| Field | Source | Kind |
|---|---|---|
| `relay` | whether `GET /channels` responded | infra state |
| `online[]` · `name` · `fileKey` · `version` | `/channels` (`ChannelInfo`) | current state |
| `current_page` · `selected` | `/channels` (`ChannelInfo`, **enriched** — see below) | current state |
| `pending_edits` | Change Feed count mirror, keyed by the file's address + `sessionId` | folded-in count |
| `pending_edits_state` | the same count file's baseline `state`, rendered only when it is not `ok` | folded-in count |
| `recently_offline[]` | previous online set minus current (hook's `last-online.json`) | one-turn transition |

- **Unsaved files.** The registry holds `fileKey` as `null`. The block then uses the entry's
  `channel`, the `synthKey`. [[figma-bridge/docs/specs/overview|overview.md]] defines that `synthKey`
  as the addressable file identity. The block uses it as both the address and the count-file key.
  This matches how unsaved files are addressed everywhere. That key is per Figma plugin session. It
  survives a reconnect but not a Figma plugin reload, so an unsaved file's counts do not survive one.
- `pending_edits` counts mutations only. It counts nodes and styles. It never counts a selection
  change or a page navigation. That matches the count mirror's own rule, so navigation alone never
  inflates it (**principles 7 and 10**). A `0` with no `pending_edits_state` means "no user edits". A `0` beside a
  `pending_edits_state` means the baseline is not trustworthy, not that nothing happened.
- Three states, not two, and absent is not `0`. The count file carries a count and a baseline
  state ([[figma-bridge/docs/specs/change-feed|change-feed.md]]), and the block renders the same
  distinction. When no count file exists, the block omits both fields. That is "unknown, no
  signal". A `state: ok` renders `pending_edits` alone. A `no_baseline` or a `gap` renders
  `pending_edits` plus a `pending_edits_state` that names which one. A `0` for an absent count would
  assert a continuous baseline. The hook has no evidence for that baseline.
- Both fields also render under `recently_offline[]`. A file's buffer outlives its connection. The
  drain does not require liveness. Its count file still exists, so a count reported only while the
  file is online would strand those records. This is a hook read of the same mirror, not a wire
  change.
- The block never carries change records. `pending_edits: N` is a signal. The records come from
  the agent's own `pull_changes({fileKey})` call. See Two tiers.

#### Degraded and empty cases (principle 10)

Serves intents 1 and 7.

- **Relay unreachable** (`curl` fails). The block renders `relay: unreachable` and `online: []`. It
  omits `recently_offline`. A transport blip is not a set of file closes, and a report that every
  file went offline would be noise. The hook does not overwrite `last-online.json` in this case. So
  the baseline survives the blip, and the next successful turn diffs correctly.
- **Relay up, no Figma plugins.** The block renders `relay: connected` and `online: []`. The hook
  still injects the block. "nothing connected" is itself the passive awareness the agent needs.

#### Reading the count files

Serves intents 8 and 9.

The `/channels` payload does not carry the counts. The hook resolves them itself from the Change
Feed's on-disk mirror. Both processes read the same setting, `$FIGMA_BRIDGE_CHANGES_DIR`. Its default
is `~/.figma-agent-bridge/changes/`. The server writes the count files and honours that setting. The
hook reads the count files and honours it too. A hardcoded directory on one side of a two-process
path contract is drift waiting to happen.

**Sanitizer parity.** A file's count directory is the `sanitizeKey` of its address. The file inside
that directory is the `sanitizeKey` of the session id. One function does both.
[[figma-bridge/docs/specs/change-feed|change-feed.md]] defines it as
`key.replace(/[^A-Za-z0-9_-]/g, '_')`, and it returns a path segment with no extension. The hook
cannot import TypeScript, so its equivalent is the pinned `LC_ALL=C sed 's/[^A-Za-z0-9_-]/_/g'`. The
locale is pinned because the two implementations agree only over an ASCII input alphabet. The regex
iterates UTF-16 code units. `sed` iterates characters or bytes, and the locale decides which. So a
non-ASCII key can sanitize to different lengths on the two sides. The real alphabet is ASCII by
construction: a Figma-issued file key, a random channel token, and a UUID session id. The fixture
table that pins the pair is drawn from that alphabet and from nothing else:

| Input | Both sides produce | What it pins |
|---|---|---|
| `Yv8QhK2nRb0aC1dE3fG4hJ` | `Yv8QhK2nRb0aC1dE3fG4hJ` | a Figma-issued file key passes through untouched |
| `sess-9f2c8d7a_b1` | `sess-9f2c8d7a_b1` | `-` and `_` are inside the kept set, so a channel token is stable |
| `4b8e1f60-2c3a-4d5e-8f01-9ab2cd3ef456` | `4b8e1f60-2c3a-4d5e-8f01-9ab2cd3ef456` | a UUID session id keeps its hyphens |
| `_unattributed` | `_unattributed` | the sentinel name is a fixed point; no UUID session id sanitizes to it |
| `fk/a.b:c` | `fk_a_b_c` | every separator, dot and colon collapses to `_` |
| `../secrets` | `___secrets` | traversal is neutralised rather than escaped |

**Which file, and the degrade.** Claude Code writes a JSON payload to the hook's stdin. The hook reads
its own `session_id` from that payload. The `PreToolUse` hook injects the same value into MCP calls.
The hook then reads `$FIGMA_BRIDGE_CHANGES_DIR/<key>/<sanitized session_id>.json`. When that file does
not exist, it reads the session-agnostic `_unattributed.json` sentinel instead and renders it
identically. It ignores a sentinel older than the Change Feed's sentinel TTL. The record's
`updatedAt` decides staleness, not the file's existence. An unreadable or malformed count file is no
signal, and it is never a wedge. The block omits both fields. The hook applies the same self-healing
discipline to a corrupt `last-online.json`.

**Why the hook resolves the counts before jq runs.** A single jq program builds `online[]` from the
`/channels` payload. A jq program cannot open a file at a path it computes, so that expression cannot
hold a per-file count field. The hook therefore resolves the counts in a **bash pre-pass**. The
pre-pass sanitizes each listed file's address. It reads the count file for each address, with the
sentinel fallback above. It builds a `{key: {pendingCount, state}}` object. It passes that object
into the jq program as an argument. The block's shape does not change. Only the build has two stages.

### Presence enrichment — `current_page` and `selected`

Serves intent 3.

[[figma-bridge/docs/specs/overview|overview.md]] owns `ChannelInfo`. The type gains two optional
fields, so the block can answer "where is the user":

```
ChannelInfo = {
  channel, fileName, fileKey, connectedAt, epoch, version?,   // identity (overview.md)
  currentPage?: string,   // page NAME  (detail via list_pages)
  selected?:    number,   // count of selected nodes  (ids via get_selection)
}
```

`currentPage` is the page name. `selected` is a count. Both are deliberately shallow. The block is
for awareness, and the agent reads detail with `list_pages` or `get_selection` when it needs it
(**principle 7**). Both fields are optional. An older Figma plugin that does not report them omits the fields.
One enriched `ChannelInfo` serves both consumers at once, from one source: the hook's `/channels`
read and `status().available[]`. One fact stays in one place.

#### Staying fresh — the plugin self-reports (principle 1)

Serves intents 10 and 11.

The registry's invariant does not change. The registry holds the facts the Figma plugin reports about
itself. The relay never infers presence from traffic. The relay is a faithful transport that
interprets nothing (**principle 1**). The Figma plugin reports `currentPage` and `selected` about itself, the
same way it reports `fileName` and `version`:

- **Initial values ride `register`.** On connect the `register` frame carries the opening
  `currentPage` and `selected`, so a just-connected entry is already complete.
- **Refreshes ride a dedicated `presence` frame, not a re-`register`.** The Figma plugin pushes a
  light `presence` frame whenever the user navigates. The relay's incoming set holds that frame
  alongside `join`, `message`, `register` and `leave`. The frame carries only
  `{ currentPage, selected }`, and the Figma plugin debounces it. The Figma plugin reuses its existing
  `currentpagechange` and `selectionchange` listeners, the same listeners the Change Feed uses. The
  relay updates that channel's `ChannelInfo` in place and parses nothing else.
- **Why not re-`register`:** `register` creates the connection `epoch`. The version handshake rides
  the same frame, and the same frame sets `connectedAt`. A re-`register` on every navigation would
  churn `epoch` and break the Change Feed's baseline each time. A fresh `epoch` reads as a reconnect
  and arms `gap` ([[figma-bridge/docs/specs/change-feed|change-feed.md]]). A separate `presence`
  frame touches only `currentPage` and `selected`. It leaves the connection-level fields untouched.
- **Debounce** coalesces rapid selection and navigation churn into at most one update per short
  window. The window is a tuning detail traded against staleness, not a contract. Freshness only has
  to hold at turn start, when the hook reads `/channels`, so a short debounce is ample.

This is why the relay stays a dumb transport. The relay never reads a `document_changed` record to
harvest presence. Such a read would couple the transport to the Change Feed's record schema. The
Figma plugin reports presence explicitly, and the relay only stores it.

### Offline detection

Serves intents 5, 6 and 12.

[[figma-bridge/docs/specs/overview|overview.md]] owns the events that remove an entry from the
availability registry. The events are a socket `close`, a missed heartbeat, and the clean-close
`leave` frame. This is what matters for the block:

- **Clean close** removes the file from `/channels` promptly through the `leave` frame. That frame is
  the Figma plugin's explicit "closing" signal. It does not wait on socket-`close` timing, which can
  lag the Figma plugin's teardown. So a clean close appears on the very next turn.
- **Unclean exit.** A crash, a closed Figma tab and a dropped network are unclean exits. After an
  unclean exit the Figma plugin pushes no `leave` frame. The heartbeat reaps the channel within ~2
  missed ticks. During that window the file still appears in `online`. The block is honest about that
  residual staleness (Limitations). A file the agent acts on in that window fails fast through the
  command-liveness watchdog, and it does not linger
  ([[figma-bridge/docs/specs/connection-liveness|connection-liveness.md]]).

**`recently_offline` is a one-turn transition.** The hook keeps `last-online.json`. That file holds
the `{fileKey, name}` of each file online at the previous `UserPromptSubmit`. An absent baseline
counts as empty, on the first turn for example. The hook holds that file in its own state directory
under the shared per-user root. The default directory is `$HOME/.figma-agent-bridge/hook/`, and
`PRESENCE_STATE_DIR` overrides it. The hook never holds it inside the Claude Code plugin's install
directory, which is version-keyed and reclaimed on upgrade. Every update of the Claude Code plugin
would wipe a baseline parked there. The hook would silently read an empty baseline on the next turn.
That baseline would then drop the very transition it exists to report. The location must therefore
outlive an update of the Claude Code plugin.

Each turn the hook subtracts the current online `fileKey`s from the previous set. The remainder is
`recently_offline`. Each entry carries the stored `name` of the file, so the block can render it. The
file is already gone from `/channels`, so its name survives only in this baseline. The hook then
rewrites the file with the current set. A file therefore appears in `recently_offline` for exactly
the one turn after it goes offline. It is a heads-up: "the file you were using is gone". The block
then omits it. Pure current-state (`online`) can't express a disappearance, so this single transition
is worth keeping.

### Two tiers — signals here, records in the feed (principle 4)

Serves intent 4.

Presence reports current state and signals. The Change Feed reports events and records. The block
never blurs them:

```
turn start → hook injects the YAML block (pending_edits: 3)         ← Tier 1: signal (count mirror)
agent sees 3 > 0 → pull_changes({ fileKey: "fk-a" })                ← Tier 2: records (server buffer)
              → { changes:[…3 records…], state:"ok" } + buffer cleared
agent reasons over user prompt + diff → acts
```

The block cannot carry the records even in principle. The hook is a separate process, and it cannot
read the server's memory. Only the count reaches the count mirror. The same split applies to
navigation. `current_page` and `selected` are state, and the block holds them. The `page` and
`select` events are records, and `pull_changes` returns them. One such event is "switched to Icons".
Current-state and events coexist under principle 4 without a naming collision. `pull_changes`'s `select` and
`page` records coexist with `get_selection` and `list_pages` in exactly the same way.

### Relationship to `status()`

Serves intent 13.

`status()` and the block render the same availability data two ways. `status()` is the on-demand
read, and the agent asks for it. The block is the passive turn-start injection, and the hook tells
the agent. There is no new concept and no duplicated source of truth. Both read the enriched
registry, so the enrichment lands in both. The block adds only what a passive turn-start view needs
beyond `status()`: the folded-in `pending_edits` signal and the `recently_offline` transition.

**`status()` reads the registry whether or not this server has joined anything (B75).** These are two
different facts: this server joined nothing, and no file is open. The reply keeps them apart.
`status()` returns `{connected: false, joined: [], available: [...], nextStep}` in both cases.
`available[]` comes from the registry. `nextStep` names the step that works. `nextStep` is
`connect({fileKey})` when a channel is live. `nextStep` is `open the file and run the plugin` when
the registry is genuinely empty. A bare `disconnected` answer before the registry read is wrong.
On the first call of a session the relay can hold a live channel that `connect({fileKey})` joins at
once. The `figma-connection` skill maps a disconnected answer to a close and reopen of the Figma
plugin, or to a relay restart. The documented discovery path has to answer at exactly the moment
discovery is the whole question. That path is this section, and the `fileKey` param of every file-addressed tool, which
reads "from status/connect available[]".

### Relationship to the Change Feed

Serves intent 4 and docs/specs/change-feed.md intent 13.

The Change Feed owns the count mirror, the `pull_changes` drain, and the change records. The count
mirror is the on-disk source of `pending_edits` and `pending_edits_state`. This spec owns the
`UserPromptSubmit` hook and the injected block that consume them. In the block the count is a data
field (`pending_edits`). The block renders it every turn, even when it is `0`. The hook injects the
block every turn regardless. The Change Feed defines the count-mirror mechanism the hook reads: a
leading-edge write, mutations only, a per-session path, and the `_unattributed` fallback. Two
conditions gate the agent's drain: `pending_edits > 0`, or a `pending_edits_state` of `gap`. One
condition has records to collect. The other has a baseline whose hole a re-read must close. A bare
`no_baseline` obliges nothing: the reads the agent was going to make are the baseline. So
`pull_changes` runs only on turns that have something to answer for. The always-on block is the price
paid for constant presence awareness.

### Data flow

Serves intents 1, 5 and 10.

```mermaid
flowchart TB
    subgraph Plugin["Figma plugin (per file, fileKey)"]
        RG["register (initial currentPage, selected)"]
        PR["presence frame\n(currentPage/selected, debounced on nav)"]
        LV["leave frame on clean close"]
    end
    subgraph Relay["relay (availability registry)"]
        REG["ChannelInfo store\n+ currentPage/selected"]
        HB["heartbeat reaper (unclean exit)"]
        CH["GET /channels"]
    end
    subgraph Server["MCP server"]
        CF["$FIGMA_BRIDGE_CHANGES_DIR/fileKey/sessionId.json\n(count + state mirror — Change Feed)"]
    end
    subgraph CC["Claude Code plugin"]
        HK["UserPromptSubmit hook"]
        LO["last-online.json\n(hook state dir, outside the plugin install)"]
    end
    RG --> REG
    PR --> REG
    LV --> REG
    HB --> REG
    REG --> CH
    CH -->|online, version, current_page, selected| HK
    CF -->|pending_edits and state per file| HK
    LO <-->|diff for recently_offline, then rewrite| HK
    HK -->|always-on YAML block as text| Agent
    Agent -->|pull_changes when pending or gap| CF
```

### Design constraints

Serves intents 4, 8, 10 and 14.

These Figma and Claude Code facts shape this design:

- The hook cannot read server memory. A `UserPromptSubmit` hook is a separate process. It reads
  presence over HTTP (`GET /channels`). It reads the pending count from the on-disk mirror. It never
  reads the server's in-memory buffers. This is why the records stay in `pull_changes`, and why the
  hook reports only the count.
- `/channels` is HTTP on the relay's port. A shell hook reads it with a plain request. The hook
  uses the default `18080`, and an explicit env var overrides it. The server uses the same
  default-plus-override. [[figma-bridge/docs/specs/overview|overview.md]] owns the relay address.
- The hook cannot import TypeScript. A shared TS function computes the count-file path on the
  writing side. A shell expression computes it here. So a checked-in fixture over an ASCII alphabet
  holds the two together, not a shared module (Reading the count files). A drift would silently
  render the count as absent on a file that has one.
- `sessionId` is hook-injected, not agent-authored. The Claude Code `session_id` keys the
  count-file path. A `PreToolUse` hook injects that value into MCP calls. The `UserPromptSubmit` hook
  reads count files with its native `session_id`, the same value. The `_unattributed` sentinel is the
  degrade. [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] and
  [[figma-bridge/docs/specs/change-feed|change-feed.md]] own the mechanism. Presence adds no new
  `sessionId` consumer.
- Presence is global, not session-scoped. `/channels` lists every file with a live Figma plugin.
  On a local relay those files are the user's open files. For discovery that global view is correct,
  and it lists every file the agent can address. "Which files am I actively on" is the server-side,
  per-session `status().joined[]`, a different question. The registry is never keyed by session.
- The Figma plugin already listens for navigation. The `currentpagechange` and `selectionchange`
  listeners exist for the Change Feed, so the Figma plugin reports `currentPage` and `selected` on
  them. This adds no new event surface.
- Unclean exits send no signal. Figma delivers no reliable universal "closing" event across every
  path: a crash, a tab close and a network drop. So the `leave` frame covers only clean closes, and
  the heartbeat is the backstop. Hence the honest stale window below.

### Limitations (honesty — principle 10)

Serves intents 2 and 15.

- **Best-effort, not authoritative.** A Figma plugin that crashed, or one whose tab closed, lingers in
  `online` until the heartbeat reaps it, within ~2 missed ticks.
  [[figma-bridge/docs/specs/connection-liveness|connection-liveness.md]] owns that interval, and it
  also fast-fails a command to that file. The block does not report a version-skewed Figma plugin in
  advance. The hook cannot run the server's compare. The loud
  `INCOMPATIBLE` failure reports the skew on first use. The block reduces surprise. The loud failures
  (`DISCONNECTED`, `INCOMPATIBLE` and `WRONG_FILE`) remain the real guard.
- **Fresh only at turn start.** The hook runs on `UserPromptSubmit`. The hook does not re-inject state
  that changes mid-turn. The agent that needs the freshest view calls `status()` for availability, or
  re-reads the affected nodes.
- `current_page` and `selected` are shallow and debounced. They report the page name and a
  selection count, coalesced over a short window. That is enough for "where is the user," not a live
  cursor. `list_pages` and `get_selection` return the detail.

## Acceptance criteria

Run each command from the repository root. Each command passes when it exits 0.

- [ ] `bun test test/presence-hook.test.ts -t 'formats online files|empty online'` (intents 1 and 3).
- [ ] `bun test test/presence-hook.test.ts -t 'recently_offline'` (intent 5).
- [ ] `bun test test/presence-hook.test.ts -t 'relay unreachable'` (intent 7).
- [ ] `bun test test/presence-hook.test.ts -t 'parity|sanitized'` (intent 8).
- [ ] `bun test test/presence-hook.test.ts -t 'no signal|self-heals'` (intent 9).
- [ ] `(cd packages/relay && bun test test/relay.test.ts -t 'currentPage/selected|ignores presence')` (intents 3 and 10).
- [ ] `(cd packages/relay && bun test test/relay.test.ts -t 'leave frame reaps')` (intent 12).
- [ ] `(cd packages/shared && bun test test/channel-info.test.ts)` (intent 3).
- [ ] `(cd packages/server && bun test test/tools/session.test.ts -t 'handleStatus')` (intent 13).
- [ ] The hook keeps `last-online.json` under `$HOME/.figma-agent-bridge/hook/` or `PRESENCE_STATE_DIR`, never inside the install directory of the Claude Code plugin (intent 6).
- [ ] The block holds no change record, and no line that reports a version skew (intents 4 and 15).
- [ ] A presence frame changes `currentPage` and `selected` only. The `epoch`, `connectedAt` and `version` of the entry stay the same (intent 11).
