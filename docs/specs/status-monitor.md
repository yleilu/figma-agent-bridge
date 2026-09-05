---
title: "Agent Status Monitor (Plugin UI)"
created: 2026-07-18T21:40:00+08:00
tags:
  - figma-bridge
  - specs
  - plugin-ui
  - status
  - presence
  - agents
type: spec
related:
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/specs/request-envelope]]"
  - "[[figma-bridge/docs/specs/plugin-presence]]"
  - "[[figma-bridge/docs/specs/claude-plugin]]"
  - "[[figma-bridge/docs/specs/design-system]]"
  - "[[figma-bridge/docs/specs/version-handshake]]"
  - "[[figma-bridge/docs/principles]]"
---

# Agent Status Monitor (Plugin UI)

> This spec obeys [[figma-bridge/docs/principles|the principles]]. It defines the Figma plugin's
> **UI iframe** and the **agent→UI status channel** that feeds it. The channel carries what an agent
> reports to a human while it works. This spec also defines how the panel degrades when no agent
> talks. [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] defines the identity
> headers. That spec is the SSOT for them, and this spec consumes them. The agent-facing presence
> block is a separate mechanism in the opposite direction. It carries turn-start awareness for the
> agent, and [[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]] owns it. The panel's
> version-mismatch banner (below) renders a frame.
> [[figma-bridge/docs/specs/version-handshake|version-handshake.md]] owns that frame's compare and
> its wire contract. This spec covers only the banner's rendering, and its precedence among the
> panel's connection states.

## Why

The Figma plugin's panel today is an operator console. It holds a status pill, a connect/port form, a
disconnect button, a channel readout, and a feedback list with per-item **Send** buttons. That
surface assumes a human drives the bridge. The bridge is now agent-driven and always-on. So the panel
should instead answer the one question a human actually has while an agent builds in their file.
The question is: who is working, what are they doing right now, and what am I pointing at
while they do it. The reason is that the user keeps selecting in the same file the agent is editing.
The panel becomes a live **status monitor**. It holds one row per active agent, and the agent itself
drives that row. It also holds a connection fallback for when nothing is talking.

## What it shows — the display model

The panel renders in exactly one of two modes each frame. The rule is a **strict either/or**: the
roster, or a connection/fallback state, never both. The connection/fallback mode itself covers
several sub-states: connecting, offline, version mismatch, or no agent active. Every one of them
renders instead of the roster, never alongside it.

```mermaid
flowchart TB
    Q1{"relay connected?"}
    Q1 -- no --> C1["Connecting… / Bridge offline"]
    Q1 -- yes --> Q0{"version mismatch?"}
    Q0 -- yes --> VM["Version mismatch banner"]
    Q0 -- no --> Q2{"any agent row?\nreported or derived"}
    Q2 -- yes --> AG["Roster (Tree) + selection bar\nno connection header — connected is implied"]
    Q2 -- no --> C3["No agent active"]
```

- **No persistent connection header.** The panel never renders a connection line above the roster.
  The agents' presence is the "connected" signal. The panel renders a connection state only in the
  fallback, when it has nothing else to render. The only chrome that precedes the rows is the
  selection bar (below). The bar carries Figma-local context, never connection state.
- Connected is the gate. The panel renders agent rows only while the relay socket is up. When the
  socket drops, the panel renders the fallback instead. Agent rows are stale the moment no fresh push
  can arrive. This preserves the invariant **agent shown ⇒ connected**.
- Version mismatch pre-empts the roster. A live `major.minor` skew between the Figma plugin and
  the server is a peer fallback state to **Bridge offline**. It renders in place of the roster even
  while agents are live, because a skewed connection cannot be trusted to carry fresh agent activity.
  It is neutral, and it names no stale side. The banner holds a red dot, the bold words
  "Version mismatch", and one sentence that names both versions inline. An example is
  `Your plugin (0.3.0) doesn't match the server (0.4.0). Update either side so they match.` It
  self-clears the moment a (re)connect reports a matching `major.minor`. See Degrade / fallback.
  [[figma-bridge/docs/specs/version-handshake|version-handshake.md]] owns the frame it renders, that
  frame's compare and its wire contract. This spec only renders the banner, and it renders the banner
  without naming a stale side.
- **Resolution, top-down:**
  1. **Not connected** → the connection fallback. It renders **Connecting…** for a transient
     discovery or socket-open. It renders **Bridge offline** when the relay or the server is
     unreachable: "start the MCP / relay to connect".
  2. **Connected + version mismatch** → the **Version mismatch banner**. It pre-empts the roster even
     while agents are live.
  3. **Connected + no mismatch + ≥1 live agent** → the agent rows (roster below). This is the normal
     working state. A "live agent" is any row. An agent reported that row, or the panel derived it
     from the command traffic it is carrying (Derived presence, below).
  4. **Connected + no mismatch + no live agent** → **No agent active** ("waiting for an agent"). This
     state asserts silence. It may render only when the panel is genuinely carrying nothing: no
     reported row, and no command frame within the derived window.

### The roster — adaptive Tree

The roster holds one row per agent. Its session grouping adapts to how many agents a session has
live:

- A lone agent is a single flat row. The row has no group header. This is the common case: one
  operator, or a session whose only live agent is its top-level agent.
- A session with ≥2 live agents is a group. The group starts with a **session header row**. That
  row is the session's top-level agent, the one with no `agentId`. It carries its own status dot,
  label and status text. Its subagents nest beneath it as indented child rows, keyed by `agentId`.
- **Threshold:** a session becomes a group only when ≥2 of its agents have live rows. It collapses
  back to a flat row when it falls to one.
- **Two independent sessions on one file** are two separate rows/groups.

Each row carries a **progress dot**, a **label**, the **status text** (or a skeleton), and a
**relative timestamp**. The two live signals are the progress dot and the text/skeleton. The next
section defines them. Lifecycle covers how they transition over time.

### Row anatomy — two independent signals

A row carries two signals that mean different things, so neither is overloaded onto the other:

- **Progress dot: the loader.** A single dot carries the agent's progress. The dot's state is derived
  automatically, not hand-set:
  - **busy.** The dot is amber and pulses gently. A Figma action is in flight.
  - **ok.** The dot is green and static. Nothing is in flight, and nothing failed.
  - **error.** The dot is red and static. The agent's last report named a failure.

  "Busy" is inferred from activity, and the agent never sets it. A warning the agent wants to raise
  goes in the text, not in the dot. The dot carries progress only: busy, ok or error.
- **Text, or a skeleton.** The text is the one-line narrative from `report_status`. When a new action
  begins before its narrative arrives, the text area renders a **3-dot skeleton** instead of a stale
  line from the previous action. The skeleton is a loading placeholder.

A **busy** row is emphasised, so a run of adjacent busy rows reads as one continuous band, not
separate pills. The design system owns the exact treatment: a full-width, no-radius fill in Figma's
layers-panel style. This spec does not restate it.

### Selection bar — roster-scoped context

A thin one-line **selection bar** sits above the roster, and above only the roster. The bar names
what the user currently has selected, and it renders the **current page** at the right. The bar is
Figma-local context, not a connection signal, so it is not the connection header rejected above:

- **Roster-scoped.** The bar renders only in the roster mode. It never renders over Connecting,
  Bridge offline, Version mismatch or No agent active. It is part of the roster mode, not a third
  display mode. The strict either/or of the fallback states is unchanged.
- **Hidden when empty.** With nothing selected there is no bar. The bar is present only when it has
  something to say.
- The noun is the selection's kind. A selection whose nodes are all one type reads as that
  type's friendly plural: "2 frames selected". At one node it reads as the singular:
  "1 text layer selected". A mixed selection reads as "N nodes selected", and so does any type with
  no friendly noun. This spec owns the friendly-noun vocabulary as UI copy. An unlisted type is
  never an error, only generic.
- **De-emphasised.** The bar has no dot, no icon and no emphasised count. It must never compete with
  a row's progress dot. [[figma-bridge/docs/specs/design-system|design-system.md]] owns its
  treatment.
- **Pinned.** When the roster is long enough to scroll, the bar stays pinned at the top. The rows
  scroll beneath it. The bar is context for the whole panel, not for the first row.
- **One line.** A long label or page name truncates. The page yields before the selection label does.
- **Context, not a control.** Nothing in the bar is clickable. The bar follows the user's selection
  and page as they change. Its updates are coalesced over a short window, so it may briefly lag a
  rapid drag-selection.

The panel reads this from the Figma plugin's own sandbox report to its UI iframe. The report carries
the current page, the number of selected nodes, and their common kind (or mixed). This is a
**panel-local** signal. It is not the availability registry's presence fields. `ChannelInfo`'s
`currentPage` and `selected` ([[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]],
[[figma-bridge/docs/specs/overview|overview.md]]) stay agent-facing, shallow and count-only, and they
gain no kind.

### Styling

The panel matches native Figma UI as closely as possible.
[[figma-bridge/docs/specs/design-system|design-system.md]] owns all concrete styling: the Figma color
tokens, the Inter/11px type ramp, spacing, radius, motion, and the full-width row-emphasis rule. This
spec references that styling and does not duplicate it. The only UI parameter this feature fixes is
the window:

- **Window:** the window is resizable via `figma.ui.resize`. The default is ~340×400 and the minimum
  is ~340×160, so one agent up to many render gracefully. This replaces today's fixed 340×280.

## Identity & grouping

The panel keys and groups rows entirely from the request `meta` identity headers.
[[figma-bridge/docs/specs/request-envelope|request-envelope.md]] owns the header mechanism. This spec
owns the keying and labelling policy below.

| Concern | Resolution |
|---|---|
| **Row key** (dedupe / update / clear a specific agent) | `agentId ?? sessionId` — a subagent by its `agentId`; the top-level agent by its `sessionId` |
| **Group** (a session's agents together) | `sessionId` — the row with no `agentId` is the group's top-level agent; the rest are its subagents |
| **Display label** | `label` (agent-set, optional) `?? agentType` (e.g. `"Explore"`) `?? "Agent"` |
| **Kind** (top-level vs subagent, for indent) | derived: `agentId` present ⇒ subagent; absent ⇒ top-level |

This spec introduces no new identity field. `label` is the only agent-authored addition. It rides the
status push (below), not `meta`.

## The transport — `report_status`

A new agent-facing MCP tool lets an agent report its own status. It is a **file-addressed,
non-facade meta-tool**, and a sibling of `record_feedback`. It carries the shared
`fileTargetParamsSchema`, so it receives `fileKey` and the injected identity headers.

```
report_status({
  fileKey,                     // which file's panel (param; identity headers injected)
  text: string,                // the one-line narrative — replaces the skeleton
  level?: "normal" | "error",  // default "normal"; "error" → red dot. (Busy is automatic, never set here)
  label?: string,              // optional friendly name; else agentType / "Agent"
})
```

- The dot is progress, not level. `report_status` sets only `ok` (`normal`) vs `error`. **busy**
  is derived from activity, not passed here. A warning the agent wants to raise goes in `text`.
- **Latest-wins.** Each call replaces the calling agent's current status, keyed by
  `agentId ?? sessionId` on `fileKey`'s panel. The call also fills the skeleton with `text`. `text`
  is a single live line, not an appended log.
- **Display-only, no round-trip.** Unlike a Figma command, `report_status` never reaches the
  Figma plugin's sandbox (`code.ts` / `figma.*`). It is a UI push, delivered like feedback
  broadcasts. The Figma plugin's UI iframe renders it directly. The agent receives a quick ack, not
  a Figma plugin result.
- **File-scoped delivery.** It targets one file's channel via `channelFor(fileKey)`. It does not use
  the existing all-files `notify()` fan-out.

### Store & flow

The relay owns an in-memory, per-channel status map. It is the only actor that sees every session on
a file. A per-session MCP server sees only its own agents. The relay alone can therefore replay the
full multi-session picture. The relay stays a **dumb transport (B1)**: it stores `agent-status`
frames and broadcasts them without interpreting Figma commands. The MCP server decides what each
frame says. It already knows which tool it is calling. No command-parsing is therefore pushed into
the relay.

```mermaid
flowchart LR
    A["agent"] -->|"report_status (text/level)"| S["MCP server"]
    A -->|"any other figma command"| S
    S -->|"agent-status frame\n(report_status → text · other tool → busy+skeleton)"| R["relay\nper-channel status map (semantics-free)"]
    S -->|"forward the command"| P["plugin iframe\nlive map → Tree render"]
    R -->|"broadcast agent-status\n(channel members)"| P
    P -.->|"on register: status-sync"| R
    R -.->|"replay current statuses"| P
    HK["Stop / SubagentStop / SessionEnd hooks"] -->|"POST /agent-status/*"| R
```

The MCP server sends one `agent-status` frame per Figma tool call it handles. It sends the frame on
`channelFor(fileKey)`, and the frame carries the agent's `meta` identity. The relay upserts the frame
into the channel map by `key` and broadcasts it:

- **Text (`report_status`):** the server sends the record
  `{ key, sessionId, agentId?, agentType?, label?, level, text, activity, updatedAt }` with the new
  `text`/`level` and `activity: "busy"`.
- **Busy + skeleton (any other Figma tool call):** the server sends the same record with `text: null`
  (the skeleton) and `activity: "busy"`. That frame marks the row busy. The relay preserves the last
  narrative across this frame. A skeleton `text: null` never clears an existing `text`, so the
  skeleton only ever appears before the row's first narrative. Once a `report_status` line has
  landed, the last line stays visible while the dot alone carries "busy" through subsequent tool
  calls. This is the per-tool "clear to loading". The server decides it from the tool it is invoking,
  with no dedicated `PreToolUse` ping. It relies on the agent's `meta.sessionId`/`agentId`, the
  envelope's identity headers.
- **Settle to idle:** a `Stop` hook flips `activity: "idle"`. That hook reports that the turn ended.
  A short activity-quiet window flips it too. The dot then stops pulsing (green `ok` / red `error`),
  and the last `text` stays.
- **Replay:** on the Figma plugin's `register`, the relay replays the channel's current records. A
  reopened or reloaded Figma plugin therefore renders the agents already working at once. This
  mirrors today's `feedback-sync`.
- **Remove:** the `SubagentStop` and `SessionEnd` hooks send `{ sessionId, agentId? }` with an HTTP
  POST. The relay removes matching records from every channel map and broadcasts the removal. The
  hooks carry no `fileKey`, so removal is keyed by `sessionId`/`agentId` across files. That is
  correct, since an agent's identity is file-independent.

The store is in-memory only. It is never written to disk, unlike feedback. It self-heals: a relay
restart starts empty and repopulates from the next frames.

## Derived presence — traffic is presence

Every row above is born from a **push**: a `report_status`, or the server's busy+skeleton frame. The
server sends that frame only for an identity-bearing command. Both pushes enrich a fact the panel can
already see for itself: commands are arriving. Neither push lands when the identity headers are
absent, or when the agent simply never narrates. The panel would then sit in **No agent active**
while an hour of commands flowed through it. That is not a missing nicety. It is a false statement
about the file. The panel tells the user that nobody is working while an agent edits under their
cursor. So the roster holds a second, lower tier that the panel derives itself:

> The panel must never claim silence while command traffic is flowing.

- **Source: the frames already in hand.** Each command frame the Figma plugin receives, before it
  dispatches the frame to its sandbox, is evidence of a live agent. There is no new frame, no new
  hook and no wire addition: the panel reads presence off the traffic it is already carrying. The
  liveness `ping` is excluded. That is the bridge probing itself, not an agent working.
- **Key: one row per session.** The key is `derived:<sessionId>`, from the frame's `meta.sessionId`.
  With no `sessionId` in the envelope, every frame folds into one anonymous derived row. The envelope
  carries no `sessionId` when the identity injector is absent (see Degrade / fallback). That row is a
  single generic "an agent is working here", never a row per command.
- **Text: a verb class, not a narrative.** A derived row cannot know what the agent is doing. It
  knows only what kind of call the agent is making, and it says exactly that much. The class is one
  question asked of the command registry: can this call change the document? When it cannot, the
  class is `Reading`. A read is one such call. A context move is another, such as selecting a layer
  or switching page. When it can, the class is `Editing`. An export is its own class, `Exporting`.
  When the registry does not know a command, the class is `Working`. This is a class, never phrased
  as a report. A derived row never impersonates a `report_status` line. It pre-empts the skeleton: a
  row that is provably busy renders the class it is busy with.
- The dot means traffic, not a call in flight. A derived row's progress dot is amber for as long
  as the row lives. It is amber because the panel observed a frame within the window. The panel did
  not observe whether that call has returned. Only a reported row's dot tracks an actual in-flight
  action (§ Row anatomy).
- Reported pre-empts derived. A reported row for the same session replaces that session's
  derived row. A derived frame never overwrites it, never revives it and never sits beside it. One
  agent is one row, and the narrative always pre-empts the class. The anonymous row claims no
  session, and so it cannot be matched to one. Any reported row pre-empts it. The reason is that an
  unattributable row standing next to an attributed one reads as a second agent that does not exist.
- **Expiry: 30s of quiet.** A derived row is the evidence of traffic, so it lives exactly as long as
  the evidence. It disappears 30 seconds after the last command frame for its session. It has no
  idle-fade tier. There is no narrative to leave. It is simply gone.

The tier is panel-local. Derived rows exist only inside the Figma plugin's UI iframe that derived
them. The relay never stores them, never broadcasts them, and they never reach another Figma plugin.
A `status-sync` replay repaints the reported rows and leaves the derived ones alone.

### The ghost rule — a row never outlives its agent

Presence is a claim about now, so every row expires when its source goes quiet. Each tier sets its
own clock. The new tier must never receive a row it can never retire:

| Row | Its source goes quiet when | It expires |
|---|---|---|
| Derived | no command frame arrives for its session | 30s after the last frame — the panel's own clock, since nothing outside it knows the row exists |
| Reported (`report_status` / server push) | no push arrives for that row | idle-fade at `IDLE_MS`, removed at the backstop `TTL_MS` (§ Lifecycle) |
| Either | the relay socket drops | at once — the invariant is **agent shown ⇒ connected** |

A killed agent that never fires `SubagentStop` / `SessionEnd` is exactly what the backstop `TTL_MS`
is for. The `TTL_MS` retires that row without any hook. What the clocks cannot fix is a row that is
being refreshed. The panel keys a reported row that carries no identity by its `label`. A later agent
that chooses the same label therefore writes into the same row. Such a row stays truthful about its
latest reporter, and it says nothing about the one that ended. But a human who reads it as the
earlier agent sees a ghost that appears to be still working. `sessionId` and `agentId` are the fields
that separate the two (§ Identity & grouping). No timeout can separate agents that share a key.

## Lifecycle — busy / idle / removed

Two timescales drive a row. The fast **activity** state has a timescale of seconds, and it covers the
dot and the skeleton. The slow **presence** state has a timescale of minutes: muted, then gone.

```mermaid
stateDiagram-v2
    [*] --> Busy: first command (report_status → text · other tool → skeleton)
    Busy --> Busy: report_status (text) / another tool (skeleton)
    Busy --> Idle: Stop hook / activity quiet
    Idle --> Busy: any command
    Busy --> [*]: SubagentStop / SessionEnd / TTL
    Idle --> [*]: SubagentStop / SessionEnd / TTL
```

- **Activity (the dot, seconds):**
  - **Busy.** The dot is amber and pulses. A command is in flight or recent. That command is a
    `report_status` or any Figma tool call. The text renders the latest `report_status` narrative. It
    renders a **skeleton** instead when the current action has not been narrated yet. The skeleton is
    just Busy with no text, so the Busy transitions below cover it.
  - **Idle.** The dot is green (`ok`) or red (`error`), and static. There is no recent activity, or
    the turn ended (the `Stop` hook). The last `text` stays. A row that reaches idle with no
    narrative settles to a default line ("Done"), not a skeleton. A green row never renders a
    skeleton.
- **Presence (the row, minutes):**
  - **Muted.** After `IDLE_MS` (~45–60s) of no activity the whole row dims. The row is present, so
    you can still see who is here, but that agent is clearly not working.
  - **Removed.** An authoritative end signal removes the row.
    - **`SubagentStop`** → that one `(sessionId, agentId)` subagent row.
    - **`SessionEnd`** → all rows for that `sessionId`. This is the backstop for the top-level agent,
      which has no `SubagentStop`.
    - **Backstop TTL** (`TTL_MS`) → any row whose activity is older than the timeout, if no hook ever
      fires. The cases are an absent hook, a crash, and a lost signal. This prevents permanent
      ghosts.

`IDLE_MS` and `TTL_MS` are single tuning constants: `IDLE_MS` ≈ 45–60s, and `TTL_MS` ≫ `IDLE_MS`, in
minutes. The busy→idle activity-quiet window is a few seconds.

## Hooks

This feature adds three `hooks.json` entries. They sit alongside the existing `PreToolUse` identity
injector and the `UserPromptSubmit` presence hook. The Claude Code plugin delivers all of them, per
[[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]]:

- **`Stop`.** The hook sends `{ sessionId }` with an HTTP POST, and reports that the turn ended. The
  relay then settles that session's rows busy → idle.
- **`SubagentStop`.** The hook sends `{ sessionId, agentId }` with an HTTP POST. The relay removes
  that subagent's row.
- **`SessionEnd`.** The hook sends `{ sessionId }` with an HTTP POST. The relay removes all of that
  session's rows.

They reach the relay by an HTTP call, like the presence hook. They need no MCP server and no
`fileKey`.

No hook is needed for busy + skeleton. That signal is derived at the relay from the command stream it
already forwards (§ Store & flow). It realises the intended per-tool "clear to loading" with no
`PreToolUse` ping. It also avoids a second `PreToolUse` hook that races the identity injector on
`updatedInput`.

## Wire additions

New relay-level frames, transport only, not Figma commands:

The per-agent **status record** is
`{ key, sessionId, agentId?, agentType?, label?, level, text, activity, updatedAt }`. `text` is
`null` while the row is a skeleton, with no narrative yet. `activity` is `"busy" | "idle"`. New
relay-level frames and endpoints, transport only, not Figma commands:

| Frame / endpoint | Direction | Payload / effect |
|---|---|---|
| `agent-status` | relay → plugins (one channel) | the relay's updated record after a command (text set · text→skeleton · busy · settled) |
| `status-sync` | plugin → relay (on register) | request the channel's current records; relay replies with the set |
| `agent-status-remove` | relay → plugins | `{ sessionId, agentId? }` — remove matching rows |
| `POST /agent-status/settle` | `Stop` hook → relay (HTTP) | `{ sessionId }` — busy → idle |
| `POST /agent-status/remove` | `SubagentStop` / `SessionEnd` hooks → relay (HTTP) | `{ sessionId, agentId? }` — remove rows |
| `version-mismatch` | relay → plugins (one channel) | `{ plugin, server }` — **route-only**: the relay stores nothing. Unlike `agent-status`, it is never a roster row and it is never TTL-swept. [[figma-bridge/docs/specs/version-handshake|version-handshake.md]] owns the frame, its server-side compare, and the `{ channel, plugin, server }` shape it arrives in. |

These are new message types, not changes to existing command/reply framing. They therefore carry no
version-skew risk beyond additive handling. An older Figma plugin simply ignores an unknown broadcast
type.

Derived presence adds nothing to this table. The panel derives it inside the Figma plugin from the
command frames it already receives. It therefore needs no frame, no endpoint and no field on the
wire. A derived row carries only one mark, that it is derived. That mark is panel-local and never
serialized.

## What is removed from the panel

The status monitor replaces the old surface of the Figma plugin's UI iframe. Removed:

- the **feedback panel** and its per-item **Send** buttons. Feedback moves to an agent-driven flow
  (see Out of scope).
- the **connect / port form** and **Retry**. Connection is automatic, and discovery is internal.
- the **Disconnect** button. There is no manual disconnect.
- the **channel readout**. The channel is internal transport, never agent- or human-facing.

The underlying relay connection, discovery, presence, and B3 identity plumbing are unchanged. Only
what the Figma plugin's UI iframe renders changes.

## The agent-facing skill

Knowing when and what to `report_status` is guidance, not mechanism. An agent-facing **skill** in the
Claude Code plugin owns that guidance, not this spec. The skill's job is to prompt an agent to report
a concise, human-meaningful line. The agent reports it at the start of a unit of work and during it.
The skill also prompts the agent to choose an appropriate `level`. It prompts the agent to set a
`label` when the default (`agentType`) is unhelpful. This spec defines only the tool and the panel it
feeds.

## Degrade / fallback

- **No `PreToolUse` identity hook** (headers absent) → `sessionId`/`agentId` are absent. The panel
  keys an agent that still calls `report_status` by a self-supplied `label`, when it gives one.
  Without a `label` the panel renders it as a single generic "Agent" row. The panel never errors on
  missing identity. An agent that reports nothing at all is still visible. Its command traffic
  carries no identity either, so the panel derives the one anonymous row (Derived presence). Identity
  enriches the roster. The roster's existence never depends on it.
- **No cleanup hooks** → rows never receive an explicit clear. The **idle-fade** and the
  **backstop TTL** guarantee that they mute and then disappear anyway. Cleanup hooks are an
  optimisation over the TTL, not a correctness dependency.
- **Figma plugin reloaded / reopened** → the `status-sync` replay repaints current agents at once.
- **Relay restarted** → maps start empty. The next pushes repopulate them. Nothing is lost that is
  not re-derivable from live agents.
- No agent ever pushes (relay connected) → the panel derives its rows from the command traffic
  instead. It reaches the "No agent active" resting state only once that traffic has been quiet for
  the derived window too. A resting panel with no traffic behind it is correct, not an error.
- **Version mismatch** → the panel renders the banner instead of the roster, however many agents are
  live. It self-clears on a matching (re)connect. The Figma plugin resets its mismatch state on every
  connect attempt, and again on socket close. The banner therefore persists only while a fresh,
  skewed connect keeps re-asserting it. The absence of a frame after a healthy reconnect is the
  clear. No separate "matched" push is needed.

## Out of scope

- **Feedback send-flow.** This spec removes the feedback UI. The button is gone, and how feedback is
  sent now is a separate follow-up spec. That spec covers an agent-driven send path.
  `record_feedback` (writing feedback) is unchanged.
- **`meta` identity injection.** [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] and
  its implementation own the `PreToolUse` hook and the `sessionId`/`agentId`/`agentType` plumbing.
  This spec does not build them. This panel consumes those headers.
`report_status` is a non-facade meta-tool, and a sibling of `record_feedback`.
[[figma-bridge/docs/specs/tool-surface|tool-surface.md]]'s count formula records it.
