---
title: "Change Feed"
created: 2026-07-09T16:20:00+08:00
tags:
  - figma-bridge
  - specs
  - change-feed
  - staleness
  - freshness
  - attribution
  - hook
type: spec
related:
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/specs/tool-surface]]"
  - "[[figma-bridge/docs/specs/component-index]]"
  - "[[figma-bridge/docs/specs/plugin-presence]]"
  - "[[figma-bridge/docs/specs/connection-liveness]]"
  - "[[figma-bridge/docs/specs/request-envelope]]"
  - "[[figma-bridge/docs/specs/version-handshake]]"
  - "[[figma-bridge/docs/specs/id-generation]]"
  - "[[figma-bridge/docs/specs/claude-plugin]]"
  - "[[figma-bridge/docs/principles]]"
---

# Change Feed

## Requirements

### Purpose
This spec obeys [[figma-bridge/docs/principles|the principles]]. It defines the change feed: how the
bridge captures the edits in a Figma file, attributes each edit to the session that caused it,
buffers the edits per file and per session, and reports them to the agent. Tool contracts are
authoritative in [[figma-bridge/docs/specs/tool-surface|tool-surface.md]]. The wire envelope is
authoritative in [[figma-bridge/docs/specs/request-envelope|request-envelope.md]]. This spec
defines the design that those docs absorb.

### Intent
1. Before the agent acts on a file, it must be able to read what changed in that file since its
   last drain and that its own session did not cause.
2. The change feed must stay a hint and never claim to catch every change. An action on a removed
   node must still fail with `NODE_NOT_FOUND`.
3. The change feed must never report a history as continuous when it is not. Each detected loss of
   a change and each detected disconnect must set the baseline state to `gap`. A history with no
   anchor must report `no_baseline`. The feed must never discard a change silently.
4. The unit of attribution must be the Claude Code session. Each session must receive the changes
   that the user and the other sessions cause, and never the writes of its own session or of its
   subagents.
5. Where attribution is not certain, the change feed must report too much rather than too little.
   Only the residuals that the Limitations section states can hide a change from a session.
6. A change that Figma delivers late must still be attributed to the command that caused it,
   however long the delay.
7. After a session stops dispatching commands, its claims on nodes must release, so that the later
   edits of the user on those nodes reach that session.
8. The activity of one session must not cause a different session to receive its own writes as
   foreign changes. The one exception is the backstop on the number of writers that hold retained
   claims at one time.
9. A drain must let the agent tell a write of its own session that landed and was then overwritten
   from a write that never landed.
10. A change record must carry the final value of each changed property that fits the size caps.
    Each changed property must appear by name, and the feed must never drop a change to make room
    for a value.
11. A drain must stay bounded. A truncated drain must return the changes that fit, and a mechanical
    count of the places that hold the rest.
12. The change feed must never spend the relay send budget that a command reply needs.
13. The presence block must carry, on each turn, the pending-edit count and the baseline state of
    each file. The count must count distinct changed things outside the reading session.
    Navigation must never raise it, and a missing signal must never read as zero.
14. `pull_changes` must return the changes already captured, whatever the liveness of the file. It
    must never join a channel as a side effect, and it must never guess which file the agent meant.
15. A component-relevant change must mark the component index stale for every session, whichever
    session wrote it.
16. With no session id, a lone session must keep the single-agent behavior: its own writes drop and
    the edits of the user reach it. The feature must never become silently inactive.
17. The change feed must report page and selection changes as latest-wins context. A context record
    must keep a bounded size, also for a large selection.
18. A drain must never expose the session ids of other sessions. It can only label a change as
    caused by another agent.
19. The change feed must never lock, queue, order or reconcile concurrent writers. It only reports
    what each writer did.

## Design

### Overview

Serves intents 1 and 2.

Between two agent turns the file keeps changing without the agent. The user moves, renames,
restyles and removes nodes. A second agent session on the same file writes to it too. The agent's
last read is a snapshot that silently goes stale. So the agent plans against nodes that moved or no
longer exist, and it acts on ghosts.

The change feed gives the agent a cheap way to ask one question right before it acts. That question
is *"what changed that I did not cause, since I last looked?"* The *I* in that question is what
makes the design hard. One Figma plugin serves every session on the file, and the relay broadcasts
one frame to all of them. So the Figma plugin must establish causation where the writes happen. It
alone knows which command touched what. Each session's own server must apply that causation where it
reads the writes. While the Figma plugin is connected, it records document mutations into a
per-file, in-memory buffer on the server. A `pull_changes` tool drains that buffer on demand. The
always-on presence block carries the pending-edit count and the baseline state each turn
([[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]]). They are its `pending_edits` and
`pending_edits_state` fields. So the agent drains only on turns where something actually changed, or
where the baseline is not trustworthy.

The buffer does not hold one net effect per node. It holds a short **history of runs**. A run is one
writer's unbroken stretch of work on an id. The buffer collapses a run to the properties it left
changed and the values it left them at. That history is what lets a drain answer *who caused this
value* rather than only *what is it now*. It is the difference between two things an agent learns.
The first is that a node's `x` is `20`. The second is that its own `x = 10` landed and was then
overwritten.

It is pull-based by necessity. An agent only perceives state when it calls a tool. Even MCP resource
subscriptions never reach the agent's reasoning loop. So the design is a pollable tool plus a hook
that reports the signal, not a stream.

It is a hint, not a guarantee (**principle 10**). The change feed is a nudge. It reduces stale-action
surprises and lets the agent re-plan proactively, but it never promises to have caught every change.
The ultimate guard remains that acting on a removed node fails loudly (`NODE_NOT_FOUND`). The change
feed's job is to make that rare, not to replace it.

### Scope

Serves intents 1, 2 and 19.

**Covers:** the edits the Figma plugin captures from Figma events while it is connected. The spec covers
the source-side attribution of each change to the session whose command caused it. It covers the run
model the buffer collapses into, and the values its records carry. It covers the plugin-side
accumulator and the flush policy. It covers the `document_changed` push frame and the attribution it
carries. It covers the per-`fileKey` server buffer and the per-consumer subtraction it applies on
ingest. It covers the `mine` residue that subtraction leaves behind. It covers the buffer's baseline
states. It covers the `pull_changes` drain. It covers the on-disk count mirror that feeds
`pending_edits` into the always-on presence block.
[[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]] owns the `UserPromptSubmit` hook
itself.

**Does not cover:**

- **Offline change tracking.** Figma fires no events while the Figma plugin is closed. Figma exposes
  no document version number or timestamp (see Design constraints). Edits made while disconnected
  are invisible. The change feed reports an untrustworthy baseline as untrustworthy. An
  untrustworthy baseline obliges a full re-read. The change feed does not reconstruct history.
- **Variables.** `documentchange` does not fire for variable edits. This is a known Figma gap.
- **Before-values.** A record carries the final value of each changed property, never the value it
  held before. `documentchange` supplies no old value. The buffer holds no document snapshot to
  derive one. So *what it was* is only ever the agent's own last read. The agent therefore computes
  a diff against its own snapshot, and the change feed does not hand it one.
- **Values that do not fit, and values a create would need.** A record reports a property by name
  alone when its value exceeds the size cap (see Values, and the cap that bounds them). `create` and
  `delete` records carry no values at all. A create's "final value" is an entire node spec. The
  agent re-reads the node in both cases. The names-only record survives as the fallback, not as the
  rule.
- **Write arbitration.** The change feed reports. It does not lock, queue, order or reconcile
  concurrent writers. Two sessions writing the same node both succeed, and last write wins in Figma.
  Afterwards the change feed reports to each session what the other did. Whether an agent should
  then yield, redo or ask is tool usage, not a capability of the change feed.
- **Per-property causation between writers.** The design resolves causation to a **run**, never to a
  property inside one. A run is one writer's unbroken stretch of work on an id. Where a run names
  several writers, the design does not claim which of them set which property (see Limitations). The
  one per-property split it does make is *this session versus everyone else*, and `mine` carries it.
- **Sub-session attribution.** The writer key is the session. Subagents inside one session share it
  (see The writer key is the session). They share it because they share one server, one buffer and
  one count file.
- **The component index's own freshness.** The component index consumes the same push
  ([[figma-bridge/docs/specs/component-index|component-index.md]]). This change feed is a parallel
  consumer of one frame, not a replacement.

### Three-layer placement

Serves intents 1 and 13.

The bridge holds the listeners, the self-write attributor, the accumulator and the push frame. It
also holds the attribution that the push frame carries, the server buffer and the count mirror. The
server buffer subtracts per consumer and holds a per-id run history. The bridge contract is uniform
(**principle 1**) and per-file (**principle 3**). `pull_changes` is a no-opinion tool (**principle 9**, **principle 7**, **principle 13**). The
mechanics of reading the block and draining before acting are tool usage. The design-loop skill owns
them (**principle 14**). The change feed is a best-effort freshness hint, never an authoritative guarantee
(**principle 10**). This feature spans all three layers, and the split is load-bearing.

| Layer | Responsibility here |
|---|---|
| **Bridge** | Plugin listeners → self-write attributor → accumulator → the enriched `document_changed` push (**principle 1**); server buffers per `fileKey` (**principle 3**), each subtracting its own session's writes on ingest; the count mirror file. Carries changes faithfully; compacts events into runs, carries the values they left and names their writer, but never interprets node *meaning* (**principle 1**). |
| **Tool** | `pull_changes({fileKey, limit?, detail?})` drains the buffer and returns it in a compact, bounded envelope (**principles 7 and 13**), folded per id by default and per run on request. Pure capability, no opinion (**principle 9**). |
| **Plugin** | The count mirror feeds `pending_edits` / `pending_edits_state` in the always-on presence block. The design-loop skill states the mechanics of the loop: which field to read, when the drain is worth a call, what a broken baseline obliges. That is tool usage under **principle 14**, not taste. It is how an agent operates the surface, and it has no defensible alternative reading. Anything about how often to re-check beyond that is a preference (re-read before every batch, not just before a destructive one), and `figma-bridge-prefs` holds it. |

A client without the skill can still call `pull_changes` deliberately. The tool carries no opinion
(**principle 9**), and the skill only documents its operation.

### Events captured

Serves intents 1 and 17.

The Figma plugin's sandbox holds three `figma.on(...)` listeners. `documentchange` carries both node
and style changes. Style edits arrive as its `STYLE_CREATE` / `STYLE_DELETE` /
`STYLE_PROPERTY_CHANGE` subtypes. A separate `stylechange` listener is redundant, and the
Figma plugin does not use one. The accumulator takes node and style changes, each into its own
collapsing map. A map's entries are that id's runs. Page and selection are latest-wins single slots,
so their noise cannot flood the buffer.

| Listener | Treatment | Yields | Why captured |
|---|---|---|---|
| `documentchange` | accumulate into **node map** and **style map** (keyed by id, each entry a run list) | node `create` / `update` / `delete`; style `style_create` / `style_update` / `style_delete` | The core signal — the only source of user moves/renames/**deletes**, and (via STYLE_* subtypes) style edits. |
| `currentpagechange` | latest-wins slot | `page` record (`id`, `name` of the now-current page) | Context: where the user is. No payload — read from `figma.currentPage`. |
| `selectionchange` | latest-wins slot | `select` record (bounded `ids`, `count`) | Context: where the user is working. Ephemeral, never a mutation. No payload — read from `figma.currentPage.selection`. |

Deliberately excluded: `stylechange`, `drop`, `run`, `close`, `textreview`, codegen, FigJam timers,
ui `message`.

### Attribution — which session caused a change

Serves intents 4, 5 and 12.

`origin: 'LOCAL'` covers the user's edits and every edit the Figma plugin issues alike (see Design
constraints). So a change is only ever separable from the agent's own work at source. It is
separable only by which command was running when it happened. That is the whole reason the write
scope exists. It is also the reason attribution cannot stop there. One Figma plugin serves every
session on the file, and the relay broadcasts one `document_changed` frame to all of them. A drop
the Figma plugin decides is a drop for everyone.

That is not a tuning question. A Figma plugin that drops what session A caused makes A's work
invisible to session B. B's change feed then reports `pending_edits: 0`, which the design defines as
*nothing changed, the snapshot is good*. B is confidently wrong over a stale snapshot. That is the
exact failure the change feed exists to prevent, reached with another agent in place of the user,
and reached silently.

So the Figma plugin attributes and the consumer subtracts. The Figma plugin stamps every record with
the sessions that caused it. Each server drops the records stamped with its own session, and keeps
the rest. Every other split fails on a fact of the transport:

- The Figma plugin cannot subtract per consumer. The relay is a dumb broadcaster with no
  unicast. One frame reaches every member of the channel, or none does. A per-consumer frame would
  mean N frames on the socket that also carries command replies. Those N frames spend the one
  budget the flusher exists to protect.
- The server cannot attribute for itself. It does see other sessions' command frames. The relay
  re-broadcasts channel messages to every member, so `meta.sessionId` and `params` of another
  session's command already arrive. But params name only the ids the agent chose. They cannot name
  the nodes a command created. The tree builder returns one root for a hundred nodes, which is why
  `claim` exists. They cannot name the nodes a write re-flows without naming, which needs the
  document the server does not hold. Reconstructing causation server-side would be a second, weaker
  copy of the write scope. It would drift against the real one.

Attribution therefore rides the frame, and the relay broadcasts the frame. Every consumer sees every
session's records and discards its own.

#### The writer key is the session

The unit of attribution is the **Claude Code session**. `meta.sessionId` names it
([[figma-bridge/docs/specs/request-envelope|request-envelope.md]]), and it already rides every
command frame the Figma plugin receives. The Figma plugin's UI iframe forwards it into the sandbox
alongside the principle 3 target, so the write scope can key on it. That field is an internal message field,
not a wire addition.

**Not `agentId`.** A session's subagents share its `sessionId`, and `agentId` alone separates them.
But they also share one server, one buffer and one count file. So a finer writer key would have no
distinct consumer to serve. The granularity of attribution is the granularity of consumption, and
that is the session. Two subagents in one session are one writer here, and each sees the other's
work as its own. That is correct, because they read one buffer.

`_unattributed` is a writer. A command that carries no `sessionId` opens a generation under the
reserved literal `_unattributed`. Such a command arrives when the identity hook is absent (see
Fallback). The Figma plugin stamps that command's records with the literal. A server that has never
received a `sessionId` subtracts that writer, so the degraded route keeps exactly the single-agent
behaviour. The literal is the same sentinel the count mirror keys on. It is one value in both places
by construction, not by coincidence. The writer a server subtracts and the count file it writes are
both `sessionIdentity.current() ?? '_unattributed'`. No platform session id collides with it (the
same format argument the count mirror makes). A stray agent-supplied one is the same benign
misroute.

#### A record names its LATEST writer, not everyone who has touched the id

Two sessions can both have touched one id. A moved a node, B moved it again, and both generations
are still retained when a change on it arrives. `by` names only the later toucher.

The tempting reading attributes it to the set of everyone retaining the id. That set is a truthful
answer to *"who has a claim here"*. But it answers the wrong question, and it cancels itself. Ingest
drops a record whose `by` names the reader. With both sessions named, both drop it, and the change
reaches nobody. Retention is what makes this reachable rather than exotic. Retention deliberately
remembers an id for many dispatches. So *"who has touched this"* keeps growing while *"who caused
this change"* stays singular. The two coincide only while one session writes. That is why a set
looks equivalent to the one-agent rule and is not.

Naming the later toucher costs an over-report to the superseded session. The change feed reports to
that session that a node it had written has changed. That is not a false nudge. Its snapshot is
stale, which is the signal the change feed exists to carry. `mine` names the properties it wrote
earlier, so it reads the record as *superseded*, not as *never landed*. Set against silence to both
parties, an accurate nudge to one is the cheaper failure. This design consistently prefers
over-reporting to silence.

Touch order decides which writer is later, and the wall clock does not. Every touch takes a
monotonic tick, and a new touch on an id makes that writer latest again. Elapsed time is not
evidence of causation anywhere in this design. A coarse clock would make two touches in the same
millisecond unorderable. Figma applies last-write-wins, so the latest toucher set the value a record
carries. That is what makes that session, and only that session, the one for whom the record is not
news.

#### Two masks, because the reflow rule is per consumer

`rf` stays a set, and the asymmetry with `by` is deliberate. The two masks make different
claims. `by` claims authorship of one change, and a run has one writer. So two names there is not a
richer answer but a self-cancelling one. `rf` claims only that a change is explicable as this
writer's cascade. That claim is genuinely true of several sessions at once. Two sessions working
inside one auto-layout parent each hold every child of it in their closure. A set there is a true
statement. The ingest rule keeps the asymmetry safe. A reader subtracts on `rf` only when `by` is
empty, so an `rf` bit can never suppress a named write. It acts only on a pure cascade, where "any
of these could have caused it" is the honest answer. Narrowing `rf` would strip the bit from the
loser, and would report that session its own cascade as foreign news. That is the one thing the mask
exists to prevent.

Membership in the reflow closure is as session-scoped as membership in the touched set. An id can be
inside A's cascade and stay untouched by B. A record therefore carries two attributions. The first
is the writers that touched the id. The second is the writers whose reflow closure holds it. Each
consumer reads its own bit out of each attribution.

This is what keeps property-level subtraction alive under N writers, rather than degrading it. It
also makes that subtraction more informative than the single-agent case. A cascade is noise to the
session that caused it. It is news to a session that did not cause it. That session's snapshot of
the node's geometry has just gone stale. A single global subtraction inside the Figma plugin would
destroy that for every consumer at once. Where two sessions' closures overlap, the news is lost to
both. Limitations states that residual.

The Figma plugin computes the closure, and the server consumes it. Only the Figma plugin can compute
it. It alone holds the document and the command that named the ids. The rule that consumes it runs
once per consumer, at ingest, against that consumer's own `rf` bit. That rule subtracts
`CASCADE_PROPS` from `props[]`, keeps the remainder, and drops the record only when nothing
survives. The algebra is the same subtraction either way. What is session-scoped is whose closure
the server evaluates it against.

#### What it costs

Every agent write crosses the wire. That holds on a file with one agent too, where the sole
consumer will discard the write. The design pays that cost deliberately, and the shape of it
matters:

- A file only the agent writes to still pushes a frame every flush window. An eliding design
  pushes nothing at all there. Nothing survives to accumulate, and the flusher suppresses an empty
  flush. So the cost of carrying the agent's own writes is plainest here. The Figma plugin pushes
  one frame per flush window for as long as a build runs, on a file where no other party is editing.
  Above that floor the cost is bytes rather than frames. The accumulator plus `FLUSH_MAX_WAIT_MS`
  bound the rate, and `FEED_FRAMES_PER_SEC` caps it again. Neither bound changes when more records
  fold into one flush. The design therefore preserves the budget a command reply needs. That budget
  is the constraint that would otherwise have made this design impossible. But
  `FEED_FRAMES_PER_SEC` is a live bound during a build rather than a theoretical one. The excess it
  refuses folds back into the accumulator.
- The agent's own work spends the accumulator's cap too. The accumulator's maps are keyed by id.
  A hundred-node build therefore folds to about a hundred entries rather than one per raw event. The
  cap cannot be sized against the largest build, because build size has no bound. A tree spec is
  arbitrarily large, and a `batch` can chain several inside one flush window. So `ACCUM_CAP` is a
  memory bound that a big enough build reaches. Reaching it sets `overflow`, which breaks every
  consumer's baseline, the builder's included. That is the one operation this design makes able to
  oblige a session a re-read of the file it just wrote. Limitations discloses this cost rather than
  arguing it away.
- Values are the largest per-record cost, and the design pays them on records their author
  discards. Every `update` carries the final value of each changed property that fits, the agent's
  own writes included. The agent's own server drops those at ingest. On a file with one agent those
  writes are the whole population. So the design pays the full value cost for zero delivered
  information. It is the same deliberate trade as carrying own-writes at all. The Figma plugin
  cannot know who is listening. The design pays that trade in bytes as well as frames.
  `VALUE_MAX_BYTES` × `RECORD_VALUE_BUDGET` bounds it per record, and the flush rate does not. So a
  build makes frames no more frequent, and each frame heavier.
- A co-agent's build inflates the count. A session that builds three hundred nodes leaves three
  hundred pending things in every other session's buffer. That count is honest. They did change, and
  none of them by that reader. Those three hundred records are no longer drainable in one bounded
  call. The design keeps the drain bounded rather than special-casing size. What an agent does with
  a large foreign count is tool usage under **principle 14**. For example, an agent re-reads a region rather
  than consuming three hundred records.

The alternative elides at source whenever the Figma plugin believes the frame carries one session's
work alone. The design does not take it, because the Figma plugin cannot know. The relay announces
no membership, and a `join` is invisible to it. A session that joined through an explicit connect
and has only ever drained has issued no command the Figma plugin could have seen. Eliding on that
guess starves exactly the consumer that is quietest: silence, when the guess is wrong, to save
bytes.

#### What a second session can stand in for

A second session's writes are foreign to the first by construction. So the conditions that otherwise
need the user at the keyboard are producible by a second agent. Those conditions are a create, an
update, a delete or a rename that the agent did not cause. That change survives attribution at the
same instant the agent is writing. Attribution is checkable without a human.

Event-shape fidelity does not. An agent's edits enter through the Figma plugin's command switch. The
user's edits enter through Figma's own editor, and the runtime does not fire them identically.
Inside an auto-layout frame the user's arrow key reorders a child among its siblings. That arrow key
carries `parent` alongside the positional properties (see Design constraints). No command dispatch
causes that shape. A second session can therefore stand in for *who* caused a change, never for
*what the user's change looks like on the wire*. The two are separate claims, and only the first is
machine-producible.

### The change record

Serves intents 9, 10, 11 and 17.

```ts
type ChangeOp =
  | 'create' | 'update' | 'delete'                       // nodes
  | 'style_create' | 'style_update' | 'style_delete'     // styles
  | 'page' | 'select'                                    // context slots

type ChangeRecord = {                 // the shape on the wire — ONE RUN of one id
  op:     ChangeOp
  id?:    string      // node / style / page id. ABSENT for op:'select'.
  type?:  string      // node/style type. On delete this plus id is ALL Figma gives.
  name?:  string      // best-effort; present on create/update/page, ABSENT on delete.
  props?: string[]    // update / style_update ONLY: changed property names, sorted, deduped.
  set?:   Record<string, unknown>
                      // update / style_update ONLY: the FINAL value of each changed property
                      // small enough to carry. Always a SUBSET of props, never a different
                      // key set (see Values, and the cap that bounds them).
  pg?:    string      // best-effort locator: the page the changed node is on.
  fr?:    string      // best-effort locator: the ancestor that is a direct child of a page —
                      // the node's own id when it IS one. ABSENT on delete and when the walk
                      // cannot be performed (see The locator).
  ids?:   string[]    // select ONLY: the current selection, capped at SELECT_IDS_CAP.
  count?: number      // select ONLY: the TRUE selection size when it exceeds SELECT_IDS_CAP.
  by?:    number      // bitmask over the frame's writers[]: sessions that TOUCHED this id.
  rf?:    number      // bitmask over the frame's writers[]: sessions whose REFLOW closure holds it.
  merged?: true       // this run is two runs the accumulator folded under one of its run
                      // bounds: order lost, no change and no value lost (see The run cap).
}

// Plugin-internal, from the attributor to the flush. Writers are NAMES here: the
// bit table does not exist until a frame is assembled (see The attributor stamps names).
type AttributedRecord = Omit<ChangeRecord, 'by' | 'rf'> & {
  by?: ReadonlySet<string>
  rf?: ReadonlySet<string>
}

// What `pull_changes` returns: ONE ENTRY PER ID, whichever detail was asked for. The
// masks are spent at ingest and never reach the agent; `src` is the residue the buffer
// keeps (see `src` labels the residue).
type DrainedRun =
  | (Omit<ChangeRecord, 'by' | 'rf' | 'id' | 'type' | 'name' | 'pg' | 'fr' | 'ids' | 'count'>
     & { src?: 'agent' })          // a foreign run: {op, props?, set?, merged?} + src
  | { src: 'self', mine: string[] } // a POSITION-ONLY run: this session's own work, held to keep
                                    // the boundary it sits on. No op, no props, no values.

type DrainedRecord = {
  id?:    string
  type?:  string
  name?:  string
  pg?:    string
  fr?:    string
  mine?:  string[]    // ops and property NAMES this session is known to have caused on this id,
                      // union over its self runs — the evidence that its own write LANDED. On the
                      // folded view, narrowed to what this record reports on (see `mine`).
  // detail:'folded' (the default) — the runs projected down to one net effect for the id.
  op?:    ChangeOp
  props?: string[]
  set?:   Record<string, unknown>
  src?:   'agent'
  // detail:'runs' — node and style entries carry the runs themselves, oldest first, and NONE
  // of the four fields above. The context slots are unaffected by `detail`: they are
  // latest-wins values, never histories, so they keep `op` and have no runs.
  runs?:  DrainedRun[]
  // context slots only.
  ids?:   string[]
  count?: number
}
```

Four shapes, because the same change is four different things on its way through. It is a set of
causes in the Figma plugin. It is a bitmask on the wire. It is a run inside a per-id history. It is
a folded net effect in the drain. Naming them separately is what keeps each end's field set
decidable.

- Attribution is a bitmask over a per-frame table, not a `source` string. The frame names the
  writers once in `params.writers[]` (see The push frame). Each record carries the indices into it.
  Three reasons, in order of weight. A record needs a set of writers, which a single string cannot
  hold. Records are numerous. One flush can carry a whole build. So each record pays for the field,
  and a session id is a long opaque value to pay repeatedly. An integer is a few bytes against
  roughly fifty. The frame pays for the ids themselves once, however many records reference them
  (**principle 7**). And the two-letter names are the same economy. A field name on a numerous record is wire
  cost like any other. That is why the verbose alternative is the frame table, where the frame pays
  it once.
- Absent means unattributed, and unattributed means everybody keeps it. Every consumer keeps a
  record with no `by`. So every failure of attribution reaches someone as an over-report, never as
  silence. Those failures include a writer that won no bit, a harvest that missed an id, and an
  older peer that stamps nothing. The masks fail in the same direction the rest of the attributor
  does. Under the run model it costs one thing more. An unattributed record resolves to the empty
  writer key, which is the user's. So it merges into an adjacent user run and reads as the user's
  work. The failure stays an over-report and becomes a mislabel as well. Limitations states both.
- `rf` is node-only. No real `StyleChangeProperty` is a cascade property, so a style record never
  carries one. `by` alone decides styles. A `select` record carries neither mask. It has no id, so
  there is nothing to attribute it on. That same fact keeps it on the in-flight rule.
- A record carries `name` on create, update and page, because it materially helps the agent reason
  (*"Button/Primary was moved"*). `name` is cheap for non-deletes. A deleted node becomes a
  `RemovedNode` that carries only `id`, `type` and `removed:true`. So `name` is honestly absent
  there.
- `props[]` exists only on `update` / `style_update`. Create and delete carry no changed-property
  list. The reader re-reads the whole node.
- A wire record is one run, not one id. Where a flush window holds a writer change on one node,
  it carries two records for that id, in order. `params.changes[]` is therefore ordered, and for a
  given id the order is the run order. A consumer that reorders them corrupts the history it is
  reconstructing. Ordering across different ids carries no meaning. A record that the accumulator
  merged from two runs under `RUNS_PER_ID_CAP` carries `merged`. So the server sees a loss of order
  at source, and does not mistake it for a genuine single run.
- `select` is bounded (**principle 13**). A marquee over a thousand nodes must not put a thousand ids on the
  wire. `ids` is truncated to `SELECT_IDS_CAP`, and `count` carries the true size when truncated.
  The cap is a tuning constant, not a contract. The invariant is that a `select` record is O(1) in
  wire size.

#### Values, and the cap that bounds them

A record that names `x` as changed poses a question. A record that says `x = 20` answers one. The
difference is a re-read per node per drain, on the surface **principle 7** governs most tightly. So a record
carries a value where it is cheap and withholds it where it is not. It withholds per property rather
than per record. So one expensive property never costs the twenty cheap ones beside it.

- The attributor reads values at admit time, from the node the event carries. That is synchronous
  property access on a node already in hand, never an id resolution. So it does not disturb the
  constraint that the `documentchange` handler resolves no ids (see Design constraints). When an
  access throws, the record carries no value for that property. One such access is a read of a node
  on a page the runtime has not loaded. The property keeps its place in `props` and gains no entry in
  `set`. Reading fails toward the names-only record, never toward an exception in the handler.
- The per-property cap is `VALUE_MAX_BYTES`, measured on the value's JSON serialization. The cap
  is sized in the low hundreds of bytes. It admits a number, a boolean, a short string, a single
  paint, one effect, a constraints object or a layout mode. It refuses a vector path, an image fill,
  a long text-run array and a variable-mode map. It is the size, never the property name, that
  decides. A table of expensive property names would drift against the runtime, while a byte count
  cannot.
- The design bounds the measuring too, not only the value. Learning that an eight-kilobyte
  string, a vector network or a sixty-paint array is over the cap must not cost a full serialization.
  That serialization would run inside the synchronous handler, per property, per event, on records
  every consumer may drop. So an O(1) pre-check refuses the obvious offenders before anything is
  serialized. Those offenders are a string longer than `VALUE_MAX_BYTES` and an array longer than
  `VALUE_MAX_ITEMS`. The serializer then takes only what survives the pre-check. It is free to abort
  the moment it passes the cap. The rule that size decides is intact. The pre-check is a size test
  too. It is the same test on the cheapest available measure of size.
- The per-record budget is `RECORD_VALUE_BUDGET`. Properties are considered in ascending
  serialized size, with ties broken by name. The record carries each property while it fits both the
  per-property cap and the record's remaining budget. Ascending order maximises how many properties
  one budget answers. The tie-break makes the outcome deterministic, and therefore testable, rather
  than dependent on the order the runtime happened to list them in.
- A third budget bounds the response, not the record. `DRAIN_VALUE_BUDGET` (see Bounding) caps
  what one drain spends on values across all its entries. Past that budget, entries render
  names-only. A value these two caps admit therefore still reaches the agent only if the response has
  budget left for it.
- `props` is complete and unconditional. `set` is a subset of it. A property in `props` and absent
  from `set` is the honest form of *this changed and you must re-read it*. That is exactly the record
  the design carries when it can carry nothing better.
- `create` and `delete` carry no `set`. A create's final value is an entire node spec. That spec
  is arbitrarily large. It is useless in pieces to a reader that has never seen the node and must read
  it whole anyway. A delete has no value to report at all. This is the same judgement that already
  drops `props` on a create. It applies to the field that would have cost the most.
- Within a run, a property's value is last-writer-wins. Across runs the folded view takes the last
  run that set it (see Runs). Union is right for property names and wrong for values. Two writes to
  `x` have one final value, and a union of values is not a value.

#### The locator

Each node record carries a best-effort **`pg`** and a best-effort **`fr`**. `pg` is the page the node
is on. `fr` is the ancestor that is a direct child of that page, or the node's own id when it is one.
The attributor computes both once, on an id's first admission in a flush window. It walks `parent` on
the node already in hand. That is property access, not resolution, the same access the reflow closure
already relies on. Both are absent when the attributor cannot walk `parent`. A `RemovedNode` has no
parent, so a delete cannot locate itself.

It can still INHERIT one. A delete folds onto whatever the buffer already holds for that id. The
collapse carries `pg`/`fr` forward from the earlier run. So a node that was updated in one delivery
window and deleted in a later one arrives located. The map can say which frame lost it. What decides
locatability is therefore not the operation. It is whether anything was already buffered for that id.
A node created and deleted with no delivery boundary between them has nothing to inherit. That is
because the attributor admits the update on a node the runtime has already removed, and the walk
finds no parent.

Two ids per record is a real per-record cost under **principle 7**, and it buys two things. It makes a
truncated drain able to say where the remaining changes are, rather than only how many (see
Bounding). It also makes the standing advice for a large foreign count actionable. That advice is to
re-read the affected region rather than consume the list. Without a locator the agent has no way to
name the region. Styles are never located. A style has no place in the node tree.

### The push frame

Serves intents 3 and 4.

Records ride the `document_changed` push. The frame's identity fields ride in `meta`. That matches
the push shape [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] publishes. The body
is what changed. The headers are who and which connection is speaking:

```ts
// plugin → relay → every other channel member
{
  command: 'document_changed',
  params: {
    changes:    ChangeRecord[],   // ORDERED runs; may be EMPTY (see the opening flush)
    writers?:   string[],         // the sessions this frame's records are attributed to; the
                                  // table `by` / `rf` index into. Minted per frame, capped at
                                  // WRITERS_CAP, ABSENT when no record in the flush is attributed.
    indexStale: boolean,          // component-index discriminator — see Integration
    overflow?:  true,             // plugin-side accumulator hit its cap; records were dropped
    at:         number,           // flush timestamp, epoch ms (plugin clock)
  },
  meta: {
    fileKey: string,   // the ADDRESSABLE file identity (synthKey) — never null
    epoch:   string,   // plugin connection nonce, equality-compared only
    seq:     number,   // per-connection monotonic frame counter, starting at 0
  },
}
```

`packages/shared/src/ws-schemas.ts`'s `metaSchema` is the enforcing definition of the meta header.
The relay parses every frame and re-broadcasts the parsed object. So the relay silently strips any
`meta` field that `metaSchema` does not enumerate, before that field reaches the server. A field
described here that is not in `metaSchema` does not exist on the wire. `params` is a free record, and
the relay forwards it whole.

#### Why attribution rides `params`, not `meta`

`meta` answers *who is speaking and about which connection*. That is one value per frame.
Attribution is per record. One frame carries the work of every session that wrote inside the flush
window. So there is no single sender identity to put in a header. This is the same fact
request-envelope.md states from the other side. A push is unsolicited and broadcast, so it has no
frame-level sender.

The allow-list makes the choice practical as well as correct. The relay enumerates and enforces
`meta`. So a field added there is a change to the relay, and a stripped field is an invisible
failure. The relay forwards `params` whole. So the Figma plugin and the server can agree on the body.
The broadcaster does not have to know what it is carrying. The body is what changed and who changed
it. The headers stay the routing envelope.

It also keeps the realms as they are. The Figma plugin's sandbox mints the masks. The sandbox holds
the write scope and the events. So the sandbox assembles `writers[]` at flush and sends the whole
body to the Figma plugin's UI iframe. The UI iframe still stamps only `meta`, and still needs to know
nothing about causation. That is the same division that lets it stamp an unsaved file's identity
without the sandbox knowing a channel.

#### Wire version

`writers[]`, `by`, `rf`, `set`, `pg`, `fr`, `merged` and the one-record-per-run rule all change the
frame the server parses. So the Figma plugin and the server adopt them together, and the change bumps
the MINOR under **principle 2**.
[[figma-bridge/docs/specs/version-handshake|version-handshake.md]] enumerates the frame changes that
do. It is a coordinated change, not an optional extra field. A peer that ignores the masks does not
merely lose an enrichment. It keeps its own writes and reports them back to itself as foreign. That
is tolerable as a degrade, and wrong as a steady state. The handshake refuses a minor skew at the
file gate before the degrade can persist. That is why the degrade is a transient rather than a mode.

#### Identity — `meta.fileKey`, and it is the synthKey

`meta.fileKey` carries the **addressable file identity**. It is `figma.fileKey` when the file is
saved. It is the Figma plugin's channel when the file is not saved. That is the `synthKey` rule the
server's file gate, the availability listing and the presence hook all apply. Because a never-saved
file's channel is known only in the Figma plugin's UI iframe, the UI iframe builds the frame. The
sandbox sends records to the UI iframe, and the UI iframe stamps `meta`. The sandbox never needs to
know a channel or a connection nonce.

`synthKey` is one fact and gets one home. [[figma-bridge/docs/specs/overview|overview.md]] defines it
as part of the addressing model. This spec,
[[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]] and the file gate reference it.

The identity is not in `params`, and it is not named `fileId`. Every other frame on this wire carries
file identity in `meta` (**principle 1**, **principle 3**). **Principle 1** means one envelope, learned once. Under **principle 3** the
canonical param name is `fileKey` everywhere. The server silently drops a push whose `meta.fileKey`
is absent or empty. The server cannot route it to a buffer. Inventing a route would violate principle 3.

The server's push handler takes `(params, meta)`. The frame shape is part of the versioned wire
contract. [[figma-bridge/docs/specs/version-handshake|version-handshake.md]] enumerates the changes
to it that bump the minor under **principle 2**. The file gate refuses a Figma plugin at a skewed version with
`INCOMPATIBLE`, before the server can act on it. So a dropped push from a skewed Figma plugin is not
a silent degrade. The loud failure precedes it.

Addressing by synthKey also aligns the index's staleness key with its build key. The index is built
and read under the synthKey the agent passes. So identifying the push the same way is what makes an
unsaved file's index invalidatable at all.

A never-saved file's synthKey is per-plugin-session. It is a fresh random channel token each time the
Figma plugin is (re)opened. It is stable only across reconnects within one Figma plugin session
([[figma-bridge/docs/specs/overview|overview.md]]). So for an unsaved file a Figma plugin reload
presents as a new file. That new file has a new `fileKey`, and a new buffer opened with no baseline.
It never presents as a re-join. The epoch and opening-flush machinery below therefore carries the
reconnect case for saved files. For unsaved files a reload lands on the same honest answer (no
baseline) by a different route. The previous session's buffer and count file are orphaned.

#### `epoch` — the baseline anchor

`epoch` is the Figma plugin's **connection nonce**. It rides two paths. The first is the `register`
frame. So the channel registry holds it, and `GET /channels` reports it as a
`ChannelInfo` field ([[figma-bridge/docs/specs/overview|overview.md]]). The second is every push
frame's `meta`. [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] owns who mints it,
in which realm, and why it rides both paths. This spec owns what a mismatch means. A value that
differs from the one the buffer holds says the Figma plugin restarted. So pushes may have been
missed, and the baseline is `gap`.

The registry path is what lets a late joiner establish a baseline. The relay does not replay. It
broadcasts to the members present at send time. The join path returns only an ack with no backlog.
The server joins a file's channel lazily, on the agent's first file-addressed call. That call comes
long after the Figma plugin registered. So the server can never receive that connection's opening
flush. The server already read the registry entry to resolve the file. Reading the epoch from that
entry gives it a baseline anchor. That costs no extra frame and no replay mechanism.

#### `seq` — gap detection

`seq` counts push frames on one connection. It starts at `0` for the opening flush and increments by
one per frame. The server tracks the last `seq` it saw per `(fileKey, epoch)`. A **gap** is a frame
whose `seq` exceeds `lastSeq + 1`. A gap means the relay's token bucket dropped a frame. So the
server marks the baseline `gap`. `seq` restarting at `0` alongside a new `epoch` is a reconnect, not
a gap. The epoch change is already handled.

Gap detection is trailing. A drop is observable only when a later frame arrives on the same epoch.
Two residuals remain, and Limitations states both. A drop of the last frame of a burst with no
successor stays invisible until the next connection event. Accumulator eviction discards records at
source. The accumulator reports that eviction via `overflow`, never silently.

#### The opening flush

Immediately after a successful `register` the Figma plugin pushes one `document_changed` frame with
`changes: []`, `indexStale: false`, `seq: 0` and the fresh `epoch`.

It reaches the members already in the channel. That is exactly the case the registry path cannot
serve promptly. That case is a server that is already joined when the Figma plugin dies. That server
misses edits, and it reconnects without the user editing again. Without it that server would keep
`state: 'ok'`. The block would also report a trustworthy `pending_edits: 0` over a baseline with a
hole.
With it, the reconnect itself is the signal. It costs one empty frame per connection, and it is the
only deliberately empty frame. The flusher otherwise suppresses a flush with no admitted records and
`indexStale: false`.

### Plugin-side pipeline

Serves intents 4, 5, 6, 7, 8, 12 and 17.

Four small pieces, in order. Each piece is independently testable. None of them is inside the
command switch.

```mermaid
flowchart TB
    subgraph Sandbox["Figma sandbox"]
        CMD["command dispatch, carrying meta.sessionId as the writer"]
        EV["documentchange / currentpagechange / selectionchange"]
        WS["WriteScope: writer-tagged generations, claimed ids, reflow closure"]
        FL["SelfWriteAttributor: stamp writer names"]
        AC["ChangeAccumulator: node map, style map, runs per id, slots"]
        FLUSH["Flusher: debounce, max-wait, send budget; mints the writer table and the masks"]
    end
    subgraph UI["Figma plugin UI iframe"]
        ST["stamp meta: fileKey, epoch, seq"]
    end
    CMD --> WS
    EV --> FL
    WS --> FL
    FL --> AC
    AC --> FLUSH
    FLUSH -->|postMessage flush| ST
    ST -->|document_changed| Relay["relay broadcast"]
```

#### 1. `WriteScope` — where each session's own writes are known

```ts
type WriteScope = {
  /** Called on entry to every command dispatch, including each nested batch op, with
   *  the WRITER it belongs to — meta.sessionId, or '_unattributed' — and the COMMAND
   *  NAME, which is what decides event-causing versus read-only. Refcounted PER
   *  WRITER; that writer's outermost EVENT-CAUSING entry OPENS a generation tagged
   *  with it. Harvests the command's PARAMS and captures the reflow closure of every
   *  id they name, while those nodes still exist. A read-only command refcounts and
   *  harvests nothing. */
  enter(writer: string, command: string, params: unknown): Promise<void>
  /** Called ONCE per enter, when that dispatch settles (after the handler's promise
   *  resolves or rejects). Harvests the handler's RETURN into that writer's open
   *  generation. Refcounted; when that writer's count returns to 0 its generation is
   *  SEALED — it stops growing and stays RETAINED. */
  exit(writer: string, result: unknown): void
  /** True while ANY writer has a dispatch in flight, and no dispatch counts as in
   *  flight for longer than MAX_DISPATCH_MS. Governs the context slots only. */
  inFlight(): boolean
  /** Called by every node-CREATING code path at the moment of creation, with the
   *  dispatch's writer and the new node. Adds the id to that writer's open generation
   *  and folds the node into its closure. */
  claim(writer: string, node: BaseNode): void
  /** The writers known to have touched this id: harvested from params and returns,
   *  plus every id claimed at creation. Read over the open generations and every
   *  retained one — monotonic WITHIN a generation, and shrinking only by eviction. */
  writersOf(id: string): ReadonlySet<string>
  /** The writers whose writes can move this id's GEOMETRY without naming it — the
   *  reflow closure, captured eagerly (below). Read over the same generations. */
  reflowWritersOf(id: string): ReadonlySet<string>
}
```

Generations interleave. They do not nest. Every session's commands pass through one dispatch switch.
So a second session's dispatch can open and seal inside the lifetime of the first session's
dispatch. It can also be evicted there. The scope therefore holds one ordered ring of writer-tagged
generations, not a ring per session. The refcount that decides when a generation seals is per
writer. Overlapping dispatches from one writer still share that writer's open generation. That is
the conservative merge a single writer's own overlapping dispatches get. Dispatches from different
writers never share one generation. Merging across writers would fuse A's ids into B's attribution.
That is not a loss of precision but a wrong answer.

Harvest is generic, and its timing is part of the contract. `enter` folds the command's params into
its writer's generation. `exit` folds its return. Within a generation the set only grows. At any
depth, the walk takes every string under one of these keys. The keys are `id` / `ids` / `nodeId` /
`nodeIds` / `parentId` / `pageId` / `root` / `componentId` / `instanceId` / `results[].id`. Its
failure mode is a smaller touched set. So that writer's own records come back to it as foreign. That
is a false nudge, not a lost edit.

Creation is claimed, not harvested. A generic walk cannot recover ids that do not exist when the
command is dispatched. A tree-building command takes a nested spec of nodes-to-be and returns only
the root. So a hundred-node build would harvest exactly one id. It would report the
other ninety-nine back to their author. Every code path that creates a node therefore calls
`claim(writer, node)` at creation. Those paths are the tree builder's per-node create, single-node
create, SVG import, clone, group, duplicate-page, flatten and boolean-op. They are a small,
enumerable set of choke points. This is the one place the design does not rely on the generic walk.

The writer is threaded to the claim site, never inferred there. A claim happens deep inside a
handler. The obvious economy is to let the scope remember whose dispatch is running. That economy is
unsound here. Dispatches interleave at every `await`. So a node created after a font load or an
image fetch would be claimed under whichever session dispatched in the meantime. That misattribution
is silent, and it lands on the silence side, because the record is then suppressed for a session
that did not cause it. So the writer is a parameter of the dispatch. It is threaded from the message
that carries it, exactly the way the principle 3 target already is. It is threaded through the same
enumerable set of creating paths. The cost is a parameter on each of them, paid once.

Only a dispatch that can cause an event is harvested. A pure read mutates nothing and moves no
navigation. So Figma fires no `documentchange`, `currentpagechange` or `selectionchange` for it.
There is nothing for its membership to suppress, and every id it names is pure reach. That reach is
large. `search` returns hundreds of ids, and an `inspect` of a page root folds that page's entire
reflow closure. Membership outlives the command by design (below). So a handful of reads would
otherwise put most of the document into that session's touched set. That session's own server would
then drop the user's real edits wholesale while it reports nothing pending. That is silence, which
is the direction this design refuses. Read-only commands therefore open no generation. They harvest
neither their params nor their return. They still refcount, so `inFlight()` is unaffected. Which
commands are event-causing is a static property of each entry in the command switch, not a runtime
guess. A command wrongly classed read-only leaves its own writes unattributed. That is a false nudge
to its author. So the doubtful case is classed event-causing. A `batch` is always event-causing,
because its ops may be. A session that only ever reads therefore claims nothing and sees everything.
That is the right answer for an observer.

Retention is keyed on the command, not on the clock. `documentchange` delivery is batched and
unbounded. The runtime decides when to deliver a batch. It can defer one batch long past the exit of
the command that caused it (see Design constraints). Membership that expires on a timer therefore
fails open. A deferred event finally lands after the timer expired. The attributor then admits the
agent's own write, and `pending_edits` reports the agent's work back to itself. So every
event-causing dispatch instead opens a **generation**. That generation holds its own touched set,
its reflow closure and its writer. The scope keeps each writer's most recent `RETAINED_COMMANDS`
sealed generations. `writersOf()` and `reflowWritersOf()` read over the open generations and every
retained one. So a deferred event still matches the command that caused it. The question is not how
long its delivery took. The question is only how much that writer has done since.

A generation is sealed at `exit`, not at `enter`. Commands that await a font load or an image fetch
mutate seconds after entry. So a generation must keep absorbing harvests and claims until its
dispatch settles. `exit` is the first moment the command can no longer touch anything. It is where
the set stops growing, not where it starts expiring.

A generation therefore seals at the earlier of two moments: its dispatch settling, and
`MAX_DISPATCH_MS` after it opened. The second is sized above the slowest command that honestly
finishes. So a forced seal means a wedge and not a slow font load. That clause is not a refinement.
A dispatch that never settles is a promise waiting for a font, an image or an API that never
resolves. It would leave its generation open indefinitely. Nothing evicts an open generation and
nothing releases it. It would grow without bound while every later command merged into it.
`inFlight()` would stay true for the rest of the session, and it would suppress every page and
selection record. Sealing on age degrades that to a leak, which is the direction the rest of the
design already accepts. The forced seal also clears the refcount. A harvest that then arrives with
no open generation opens a fresh generation and folds into it. Such a harvest is a `claim`, or the
late `exit` of a force-sealed dispatch. So a genuinely slow command that does return is still
harvested, into a younger generation. That generation is retained longer than its own would have
been. That is the conservative side.

`batch` is refcounted, not re-entered. A batch re-dispatches N ops through the same switch under the
same writer. The outermost `enter` owns the generation, and the touched set accumulates across all N
ops into it. The same refcount absorbs that writer's overlapping dispatches. They share the
generation that is open, which is conservative. A shared generation is retained as long as the later
command's would be. Another writer's dispatch that arrives mid-batch opens its own generation and
shares nothing.

Three bounds, and they do different jobs. A generation is a set of ids. So retention held forever
would grow without limit. Reach that never releases would eventually claim everything the agent ever
touched. A Figma plugin that outlives many sessions would accumulate a retained set per session. One
bound answers each, and all three are scoped to the writer:

- **`RETAINED_COMMANDS`**: opening a writer's generation evicts that writer's oldest sealed one
  beyond this count. It is what covers a deferred event, because it advances only when that writer
  dispatches. An event that lands long after its own command still finds it, as long as its own
  session has not dispatched past it.
- **`RETENTION_CEILING_MS`**: when a writer has entered no dispatch for this long, that writer's
  sealed generations are evicted at once. It is keyed on idle time since that writer's last
  dispatch, not on a generation's own age. While a session keeps working, none of its generations is
  released, and `RETAINED_COMMANDS` alone decides. Once that session stops, the ceiling releases
  that session's whole retained set together. It is evaluated on read. An idle Figma plugin
  dispatches nothing, so there is nothing to wake. The attributor is the only reader.
- **`RETAINED_WRITERS`**: the number of writers that may hold a retained set at once. A writer
  beyond it evicts the whole set of the writer that has been idle longest, never part of one. A
  half-evicted ring would silently shorten that writer's reach on somebody else's activity. That is
  the coupling this scoping exists to remove. It is a backstop, not a working bound. The ceiling
  releases an idle session's set long before a file plausibly carries this many concurrently active
  ones.

The memory bound is the product, and it is a constant. `RETAINED_COMMANDS × RETAINED_WRITERS` caps
the generations the scope holds, however many sessions are on the file. So per-writer scoping costs
a known multiple rather than unbounded growth. That is what makes writer-scoping affordable, and it
is the reason to prefer it. A shared ring would give one session control of another session's
correctness. Under a global ring a peer that issues a burst of single-node updates spends the ring
in its own dispatches. A quieter session's generations are evicted after a handful of commands it
did not issue. So that session's own deferred events return to it as foreign, at a rate its peer
sets. That is not the occasional false nudge the design accepts. It is the systematic leak the
design excludes by name, a count that is never zero and therefore carries no signal. Hand-over is
session-scoped for the mirror-image reason. Another session's activity is no evidence of the first
session's hand-over. A global ceiling would let a busy session hold an idle session's claims open
while the user refines its abandoned nodes. The residual coupling that survives is
`RETAINED_WRITERS`, and it is far weaker. It takes more concurrently active sessions than the cap,
not merely a fast one. It costs the longest-idle writer its retained set. That is a false nudge to a
session that has stopped working, the accepted direction.

The ceiling exists for **hand-over**. Without it, an agent that builds a screen and stops continues
to claim nodes it touched twenty commands ago while the user refines them. Those refinements are
dropped in silence for that agent. That is the same class of failure the change feed exists to
prevent, reached from the other side. It is also reached on the normal working pattern rather than
on an exotic one. Keying it on idle time rather than on a generation's age is what keeps
`RETAINED_COMMANDS` meaningful. An agent takes a round trip through a model between calls. So under
an age-based ceiling a working agent's older generations would expire mid-task, and the count bound
would never bind at all. That would collapse the design into a wall-clock window with a larger
constant.

The count and the ceiling are sized against the same question. That question is how much can happen
between a command and the delivery of its events. Both trade the two failures against each other
gradually, never at a cliff. Sized low, retention releases before a deferred batch lands, and the
agent's own writes come back as user edits. Sized high, more of the user's work on nodes the agent
touched is dropped in silence. Each degradation grows in proportion to how far the sizing is out.

The silence residual is a property of one reader, not of the file. A generation suppresses only for
its own writer. So a user edit lost to retention is lost to the session that claimed the node. It is
not lost to a session whose masks are clear of it. But where two sessions' reflow closures overlap
it can be lost to both (see Limitations). The sizing question is the same one either way. The
failure it sizes is narrower.

`RETAINED_COMMANDS` counts dispatches, not work, and that count is uneven. Fifty single-node updates
spend fifty generations where one `batch` of fifty ops spends one. It is sized in tens of commands,
above the largest burst an agent issues while one of its earlier events is still undelivered. Reads
open no generation, and they do not spend it at all. Because the ring is that writer's own, a peer's
dispatch rate does not spend it either. `RETENTION_CEILING_MS` is sized in minutes. It sits above
the seconds-scale deferral the runtime is known to permit (see Design constraints). It also sits
above the pause an agent takes between commands, so ordinary thinking time never releases retention
mid-task. `RETAINED_WRITERS` is sized in single digits, above the number of agent sessions a single
file plausibly carries at once.

The bounds are not sized toward over-reporting. Everywhere the attributor is merely unsure, an
admitted record the agent caused is an occasional false nudge. A leak here would be systematic,
every command reporting itself back. A count that is never zero carries no signal at all. So both
bounds are sized generously, and the residual is accepted on the silence side. Limitations discloses
it there. Eviction itself is silent of necessity. The events it would leak have not arrived, so
there is nothing to report.

The ceiling's own weakness, stated: it is a wall-clock bound. A batch deferred past it is admitted
exactly as any time-bounded rule would admit it. The difference from a rule that is the only thing
separating the agent's writes from the user's is margin, not kind. Such a rule must be tight, so
every millisecond of slack is a leak. A ceiling that merely has to release once dispatching stops
can sit well above the deferral the runtime is known to permit. That margin is not unlimited. The
same constant sets how long a user's post-hand-over edits stay invisible, so it cannot simply be
raised. No upper bound on delivery is established (see Design constraints). So this is a margin, not
a proof.

Eviction is not driven by delivery confirmation. Evicting a generation the moment its events were
known to have arrived would turn both bounds into rarely-hit backstops. Nothing on the wire can
carry that confirmation. The events retention suppresses are precisely the ones that never become
records. So neither a frame nor a drain can report their arrival. Figma marks no end of a command's
batch. So even an observed arrival could not be separated from the first of several still to come.
Evicting on a partial arrival is the fail-open case again under a new trigger. The relay also
broadcasts the push to every member of the channel. So one consumer's drain speaks for that
consumer, never for the file. Keying a plugin-side rule on a server-side event would additionally
make attribution's correctness depend on the lossy broadcast channel. This design exists to answer
that channel's unreliability.

The attributor does observe every event itself, plugin-side, which is a signal the wire never sees.
Suppose the runtime delivered `documentchange` batches in the order their commands ran. An event for
an id claimed only by generation M would then prove every older generation had finished delivering.
The design does not rest on that. Batch ordering is not a documented property of the runtime, and
ids recur across generations. An agent updates the same node repeatedly. So an arriving event rarely
matches exactly one generation. A rule built on it would evict early whenever either assumption
failed, which is the leak the bounds are sized to avoid.

The reflow closure is captured eagerly and structurally. It is computed when an id enters the open
generation's touched set. That is at `enter` for named ids, and at `claim` for created ones. It is
never computed lazily when a record arrives. Two reasons, both fatal to a lazy lookup. First, a node
the command deleted can no longer be resolved, and deletion inside auto-layout is the largest source
of reflow there is. Second, the `documentchange` handler is synchronous while the node-resolution
API this codebase uses is async. So a lazy resolve inside the attributor would have to use the
deprecated synchronous variant. It would silently pin the Figma plugin's manifest to
non-dynamic-page document access.

The closure is the set of nodes whose geometry an agent write can move without naming them. Hugging
governs whether the frame resizes, not whether its children reflow. An auto-layout frame re-lays its
children whether or not it hugs. So a fixed-size stack still moves every sibling after the one that
changed.

```
reflow(id) =
    ∅                                        when id is a PAGE or the DOCUMENT
    descendants(id)
  ∪ { for each ancestor A of id, walking UP while A is an auto-layout frame:
      children(A), plus A itself when A HUGS along the axis its child can grow }
```

A page and the document have an empty closure. Neither has geometry of its own, so naming one moves
nothing. But `descendants()` of a page is every node on it, and `descendants()` of the document is
every node in the file. A page id enters a writer's touched set legitimately. `set_current_page`
names it, `duplicate_page` claims one, and `create_node` takes it as a parent. So the general
formula would put the whole page into the closure. It would subtract `CASCADE_PROPS` from every
record on it. The closure exists for nodes an agent write can move without naming them. A container
with no layout moves nothing.

The walk stops at the first ancestor that cannot resize. A fixed-size frame absorbs the change, so
its own siblings cannot move. But its children have already moved. This is narrower than "all
ancestors and their children", which on a page-root write would hold every top-level frame. It is
wider than "siblings and direct children", which leaves uncovered the nested hug chains that
design-system-first construction makes the common shape.

#### 2. `SelfWriteAttributor` — the attribution rule

```ts
type SelfWriteAttributor = {
  /** Map one Figma DocumentChange to a STAMPED record — the writers that touched
   *  the id in `by`, the writers whose reflow closure holds it in `rf`, both as
   *  NAMES — or null if the change is not one this feed represents. Also reads the
   *  final value of each changed property under the size caps, and the page/frame
   *  locator, from the node the change hands over. */
  admit(change: DocumentChange): AttributedRecord | null
  /** True if a page/select record should be recorded (false = a navigation caused
   *  by some dispatch in flight). */
  admitContext(rec: AttributedRecord): boolean
}
```

It attributes. It does not filter self-writes. The name is the behaviour. The Figma plugin's job
here is to say who caused each change. The consumer owns the drop that decision feeds, once each, at
ingest.

Node and style records carry an id, and membership alone stamps them. The context slots carry no
mutation, and they have their own rule below. A style record is matched on its key, not on the raw
id the event carries (see Design constraints). Node ids are matched exactly and never by prefix.

| Membership of the record's id | Stamp |
|---|---|
| in writer W's touched set | add W to `by` |
| in writer W's reflow closure | add W to `rf` |
| in neither, for every writer | no mask — the record is unattributed and everyone keeps it |

A record can carry both stamps, and it can name several writers in each. The two are read
independently. No record is dropped on attribution here. A change the change feed does not represent
still returns `null`. `admitContext` still suppresses a context slot while a dispatch is in flight.
What does not happen here is a drop because of who caused it. The server owns that drop (see
Subtraction at ingest), for the reason the Attribution section states. One frame serves every
session, so a drop taken here is a drop taken for readers whose answer is different.

- **`CASCADE_PROPS`** is the geometry a re-flow moves on a node the agent did not name: `x`, `y`,
  `width`, `height`, `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `rotation`,
  `relativeTransform`. All are real `NodeChangeProperty` values. `name`, `parent`, `fills`,
  `characters` and everything else are not cascade properties. A user's rename of a node the agent
  re-flowed must survive. The set is defined here because the closure is computed here. It is
  applied at ingest.
- A writer in `by` loses the whole record, with no per-property attribution. Computing
  "which Figma property names did this command set" would require a table from every tool's
  expression-object params to `NodeChangeProperty` names. Such a table is enormous and drift-prone.
  Principle 11's grammar defeats it. One atom sets many properties. It is the same refusal that makes per-prop
  attribution impossible between two writers.
- Context slots are decided per slot, and only the `page` slot can ride retention.
  `admitContext(rec)` drops a record that describes a navigation some dispatch is causing. It drops
  either slot while any writer has a dispatch in flight. The `page` slot is not dropped beyond that.
  It carries an id, so it is stamped like any other record. The session that navigated discards its
  own at ingest, while the others learn that the page changed under them. Without attribution the
  agent's own page switch would return as "the user just switched page" (a **principle 10** violation).
  Because delivery is deferred, it would return that way long after the command exited. That is why
  the page slot rides membership rather than the in-flight flag alone. A `select` record cannot ride
  membership. It carries no id, and its `ids` are the current selection rather than an identity. So
  testing them against a touched set would drop the user's selection of the very nodes the agent
  just built. That selection is the most likely thing a user selects, and exactly what the slot
  exists to report. So a selection change reaches everyone, including the session that caused it,
  whenever it arrives after its command. Both slots are latest-wins context, never mutations, and
  they never count toward `pending_edits`. So the cost is a wrong hint, never a wrong count. With
  more sessions on the file the in-flight window is open more often, so the slots are suppressed
  more often too. Both are disclosed in Limitations.

**The fail direction, stated exactly.** Everywhere the attributor is uncertain whether a given
writer touched a node, it omits that writer from the mask, and that session keeps the record. That
is over-reporting, never silence. It trades that direction deliberately in two places, both
disclosed in Limitations. The first is the reflow mask. A user's own move or resize of a node
inside a writer's reflow closure is indistinguishable at source from the cascade. That holds while
the command that captured that closure is still retained. Such a record is dropped for that writer.
The design cannot decide that case without before/after values it does not have. The second is
retention's reach. A node a session touched stays claimed for as long as its generation is retained.
So a user edit landing on it in that span is dropped for that session too. Both are the price of
source-side attribution. Both are bounded by how long a generation lives, rather than left
open-ended. Both cost the readers that hold the bit, rather than every reader on the file. Those
readers are one reader, or the several whose reflow closures overlap on that node.

Membership is asked at event time and answered from what is retained then. The `documentchange`
handler is synchronous and resolves no ids (see Design constraints). It asks only which writers hold
the record's id at the moment the event arrives. Nothing in that question refers to when the event
was delivered. That is what makes an arbitrarily deferred batch decidable at all. The answer moves
as commands are dispatched, not as an event's delivery is delayed. The one thing elapsed time alone
changes is the ceiling, which releases a writer's retained set once that writer stops dispatching.

The attributor stamps names. The masks are minted at the flush. A bit index is meaningful only
against a table, and the table is a property of a frame. `writers[]` holds the sessions named by the
records in that flush. It cannot exist while records are being admitted. The `documentchange`
handler runs one event at a time, `FLUSH_DEBOUNCE_MS` before the frame is assembled. A writer first
appearing late in the window would renumber bits already stamped. So `admit` returns writer names
(`AttributedRecord`). The accumulator folds names. The flusher assigns indices once, over the
drained batch, in a stable order.

That is also what gives `WRITERS_CAP` its meaning. It bounds the distinct writers named in one flush
window, not the sessions a Figma plugin has ever seen. A frame is a few hundred milliseconds of
document activity. So reaching the cap takes that many sessions writing concurrently. The mask is an
integer, so the cap sits below the platform's safe bitwise width. The cap sits an order above the
number of agents a single file plausibly carries. A writer beyond the cap contributes no bit. So its
records leave unattributed, and everyone keeps them, itself included. That is over-reporting, on the
safe side, and never a wrong drop. Under the run model it costs one thing more than a drop would
have. An unattributed record resolves to the empty writer key. So that writer's work merges into an
adjacent user run instead of opening its own. A run boundary is lost, and `src` reads as the user
rather than as an agent. That is still over-reporting, now also a mislabel, and stated in
Limitations. Minting per frame is what keeps both a per-flush accident rather than a state the
connection can reach.

#### 3. `ChangeAccumulator` — folds immediately, evicts loudly

```ts
type ChangeAccumulator = {
  /** Fold one stamped record into the right map/slot under the collapse algebra:
   *  into the id's LAST run when the writer sets match, otherwise as a NEW run. */
  add(rec: AttributedRecord): void
  /** Record that this batch touched an INDEX_STALE_TYPES node — set PRE-attribution. */
  markIndexStale(): void
  /** Runs held across the node and style maps — the unit ACCUM_CAP bounds. Context
   *  slots never count. */
  runCount(): number
  /** nodes.size + styles.size — distinct ids, for the eviction stage only. */
  size(): number
  indexStale(): boolean
  /** True if ACCUM_CAP pressure reached its LAST stage and forced a distinct id out.
   *  Run merges do NOT set it. */
  overflowed(): boolean
  /** Take everything and reset (including the flags), runs flattened into ORDERED
   *  records. Writers are still NAMES here; the flusher mints the table and the
   *  masks from this batch. */
  drain(): { changes: AttributedRecord[]; indexStale: boolean; overflow: boolean }
}
```

Every event folds immediately. The timer only decides when to flush, never what to keep. The
accumulator is not lossless in the limit. Under `ACCUM_CAP` pressure it applies the same
order-before-changes escalation the server buffer does, less the shadow stage it holds no shadows
for. It first merges runs. Then, once every entry is a single run, it evicts the oldest distinct id
and sets `overflow` on the next frame. The server treats `overflow` as a broken baseline. A
plugin-side loss is reported, never silent.

The escalation matters more here than it does server-side, which is why the design does not omit it
as a simplification. A server-side eviction arms `gap` on the buffer that took it. `overflow` arms
`gap` on every consumer of the file at once, the builder included. So the cheap stage is doubly
worth taking. A flush window that is run-heavy and id-light is exactly the shape that merging
handles for free. Spending an id there would oblige a full re-read from every session on the file,
to recover ordering nobody asked for.

Attribution folds with the record, within a run. The maps are keyed by id, and each entry holds that
id's runs. So two changes by the same writer set to one node inside one flush window become one run.
That run's `props` is the union of theirs, and its `set` is the later value per property. A change
by a different writer set opens a new run instead of merging. The union that is right for one
writer's `props` would, across writers, fuse two causes into one entry. It would destroy the order
that says which of them left the node as it is. Union is still what happens to the writer sets of a
record that folds into an existing run. A set that lost a writer would send that writer its own work
back.

Because the maps are id-keyed, carrying the agent's own records costs a run per distinct node rather
than an entry per raw event. What it changes is who spends `ACCUM_CAP`. The agent's own building
spends it as well as the user's editing. `ACCUM_CAP` bounds runs, not ids, a run being the unit that
costs memory. So `runCount()` is the quantity the cap is tested against, and `size()` serves only
its last stage. Two bounds act on runs, and only one of them is global. An id exceeding
`RUNS_PER_ID_CAP` merges its two oldest runs (see The run cap). Global `ACCUM_CAP` pressure merges
runs on the ids holding the most of them, oldest first, and it marks each survivor `merged`. Both
lose order and no change, so neither sets `overflow`. The accumulator evicts the oldest distinct id
only when every entry is a single run and the cap is still exceeded. That eviction does set
`overflow`. The cap cannot be sized to accommodate a build, because build size has no bound. A tree
spec is arbitrarily large, and a `batch` can chain several inside one window. So it stays a memory
bound. A build that reaches its last stage takes the `overflow` arm and breaks every consumer's
baseline, the builder's included (see Limitations).

#### 4. Flusher — emission policy

- **Trailing debounce (`FLUSH_DEBOUNCE_MS`) with a max-wait ceiling (`FLUSH_MAX_WAIT_MS`).** The
  ceiling is what makes a continuous ten-second drag flush periodically instead of never. Both are
  tuning, traded against staleness. The invariant is that the timer drops no record.
- The flusher suppresses a flush with no admitted records and `indexStale: false`. The opening flush
  is the sole deliberate empty frame.
- The change feed's frames are NOT exempt from the relay's token bucket (50 frames/s, burst 100,
  silently dropped). The bucket must not be widened for them, for the same reason the status stream
  is exempted. The bucket is per socket, and the Figma plugin's command replies leave on that same
  socket. Dropping a status frame is harmless. Dropping a paired command reply hangs the caller. So
  the change feed must never spend budget a reply needs. The invariant is enforced at source. The
  accumulator plus `FLUSH_MAX_WAIT_MS` bound the change feed to roughly one frame per flush window
  per file. The flusher additionally caps itself at `FEED_FRAMES_PER_SEC`, an order below the
  bucket's refill. It folds any excess back into the accumulator rather than dropping it. If
  measured peak frame rate ever approaches the bucket, the answer is a longer `FLUSH_MAX_WAIT_MS`,
  never an exemption. Carrying the agent's own writes changes when that cap binds rather than what
  it protects. On a file whose only writer is the agent, the Figma plugin pushes a frame per flush
  window for the length of a build. An eliding design would push none. So `FEED_FRAMES_PER_SEC` is a
  bound that actually engages during a build. The excess it refuses folds back into the accumulator.
  So the ceiling is paid in records per frame, and the budget a reply needs stays intact.
- The flusher mints `writers[]` and the masks. It takes the drained batch. It collects the writer
  names that batch carries into a stable-ordered table. It rewrites each record's name sets as
  integer `by` / `rf` masks over that table. This is the one place the two representations meet. It
  is also the only place where they can meet. The table is a property of the frame (see The
  attributor stamps names).
- Collapse has one owner and one subordinate, and one part of it is not discretionary. The server's
  collapse is authoritative. It defines the net effect the agent reads, and it applies the same
  algebra as the Figma plugin's. So the two can never disagree. A Figma plugin that collapsed
  differently would be a bug, not a variant. The Figma plugin's folding of repeated events into one
  record is an optimisation. It reduces frame size and frame count, and nothing downstream depends
  on it having happened. The run boundary is authoritative at source. The server can only fold what
  the frame carries. So a boundary lost in the Figma plugin cannot be recovered downstream. A
  Figma plugin that merged across a writer change would destroy history the server has no way to
  reconstruct. Frame economy is discretionary. The break at a writer change is not discretionary.

### Server buffer model

Serves intents 3, 4, 9 and 11.

The server holds one buffer per `fileKey` in its own memory. The Figma plugin does not hold it. The
relay does not hold it.

```ts
type WriterKey = string        // the run's foreign writers, canonically ordered and joined;
                               // EMPTY for the user or an unresolvable cause, and the reserved
                               // SELF key for this session's own. Buffer-local, derived from
                               // the surviving `by`, never emitted.

const SELF = '\0self'          // the reserved self key: not a session id, not the empty key,
                               // so it matches nothing the attributor can produce

type BufferRun =
  | {                          // a FOREIGN run — somebody else's unbroken stretch
      w:       WriterKey       // never SELF
      op:      'create' | 'update' | 'delete'
             | 'style_create' | 'style_update' | 'style_delete'
      props?:  Set<string>     // update / style_update only
      set?:    Map<string, unknown>  // update / style_update only; a subset of props
      merged?: true            // two runs were folded under a run cap: order lost
    }
  | {                          // a SELF run — this session's own, kept for its POSITION
      w:    typeof SELF        // nothing ever folds into it and nothing folds across it
      mine: Set<string>        // ops and property names this session caused at this point
    }

type BufferEntry = {
  type?: string
  name?: string
  pg?:   string
  fr?:   string
  runs:  BufferRun[]           // oldest first; NO FOREIGN RUN makes this a shadow entry
  mine?: Set<string>           // the union of its self runs' names — the shadow
}

type BaselineState = 'ok' | 'no_baseline' | 'gap'

type FileBuffer = {
  fileKey:  string
  state:    BaselineState
  epoch:    string | null      // the connection this buffer's history belongs to
  lastSeq:  number | null      // last seq seen for that epoch
  nodes:    Map<string, BufferEntry>
  styles:   Map<string, BufferEntry>
  page:     DrainedRecord | null  // latest-wins slot; masks stripped at ingest, never `src`
  select:   DrainedRecord | null  // latest-wins slot; masks stripped at ingest, never `src`
}
```

`pendingCount` counts the entries that hold at least one foreign run, across both maps. Shadow
entries never count. They record what this session itself did. A count that rose on the agent's own
writing would be the exact signal this design subtracts at ingest to avoid. Context slots never count
either. A selection or page push must not inflate the number. Otherwise the block would nudge on pure
navigation, and it would claim edits when nothing was edited (**principles 10 and 7**).

`pendingCount` counts distinct changed things, not actions, and not runs. Collapse means forty drags
of one node render as `1`. A node the user moved, an agent restyled and the user moved again renders
as `1` too. That is three runs and one changed thing. Every surface that reports it says so.

**Why per-server, not per-plugin:** the consumer owns the buffer. The Figma plugin pushes one
change. The relay broadcasts it to every other channel member. Each session's server buffers and
drains independently. Both topologies then work for free: *one session, many files*, with one buffer
per `fileKey`, and *many sessions, one file*. Under the second, each server holds its own buffer, fed
by the broadcast. So one session's drain never empties another's view. A plugin-side buffer would be
one shared thing with a drain race. Attribution makes that split load-bearing rather than merely
convenient. The buffer is where a record stops being a change and becomes a change relative to a
reader.

#### Runs — the collapse breaks at a writer change

Collapsing an id to its net effect answers *what is it now* and destroys *how it got there*. The
second question is not optional. An agent set `x = 10`. It then drains a record saying `x = 20`. It
cannot tell whether its write landed and was superseded, or whether its write never landed. The
evidence is identical and the conclusions are opposite. The wrong reading is the likelier one,
because the record names the very property the agent just wrote. Pure final-state collapse makes
*who caused this value* a question with no answer, on exactly the nodes an agent is working on.

So the buffer holds, per id, an ordered list of **runs**. A run is one writer's unbroken stretch of
work on that id. Continuous changes by the same writer collapse into it. A change by a different
writer breaks it and opens the next.

```mermaid
flowchart TB
    subgraph EV["events on one id, in order"]
        direction LR
        E1["user · x→10"] --> E2["user · x→20"]
        E2 --> E3["user · y→10"]
        E3 --> E4["agent · x→30"]
        E4 --> E5["user · x→40"]
    end
    subgraph RU["the runs held for that id"]
        direction LR
        R1["user · x=20, y=10"] --> R2["agent · x=30"]
        R2 --> R3["user · x=40"]
    end
    EV --> RU
```

Three runs is what a third session's buffer holds. In the agent's own buffer the middle run is this
session's work and carries no payload. But it still occupies its place. The boundary is what the fold
reads. So erasing it would let the two user runs become one. It would also put a value's last writer
on the wrong side of the agent's own (see `mine`).

Three properties make this affordable and correct:

- Runs are per id, never global. A writer change on one node must not shatter the collapse on
  every other node. Otherwise a co-agent writing one node while the user drags another would turn a
  forty-tick drag into forty runs. The run boundary is a property of the id's own history.
- **Within a run, last-writer-wins per property.** That is what keeps a forty-tick drag at one entry
  with one final value. It is also the only merge that is meaningful for a value. Two writes to `x`
  have one final `x`. Property names still merge by union, so a rename inside the same run is not
  lost behind a later move.
- The break is decided on the writer, not on time. Two writers alternating inside one flush window
  open two runs. One writer working for ten minutes opens one. Elapsed time is not evidence of
  causation and does not enter the rule.

The run key is the surviving `by` set. The server resolves it at ingest into a buffer-local
`WriterKey`. The server never returns it. Two runs merge only if their keys are equal as sets. `{A}`
and `{A,B}` are different writers of the same node. The empty key is different from both. That empty
key is the user, or a cause the attributor could not resolve. Session ids stay inside the process.
What leaves it is `src`, the one bit the agent can act on.

A boundary the frame carried is not the buffer's to discard. The rule that binds the Figma plugin
binds the server for the same reason. The frame is the only evidence of the order. So two runs the
Figma plugin separated must stay separate through ingest. That holds whatever the buffer does with
the records between them. This is what forces the session's own records to leave a run behind rather
than vanish. Dropping them outright would let the two foreign runs that surrounded them become
adjacent and merge. That merge would fuse a history the Figma plugin had correctly split (see
`mine`).

**The run cap.** A pathological alternation would grow one id's history without limit. That
alternation is a user dragging a node an agent keeps restyling. So an id holds at most
`RUNS_PER_ID_CAP` runs. The cap governs both layers, the Figma plugin's accumulator map and the
server buffer, because the same alternation reaches both. Beyond it the two oldest foreign runs that
are immediately adjacent merge. The survivor's `props` is the union of theirs. Its `set` takes the
later value per property. Its key is the union of their keys. The survivor carries `merged`. A self
run is never merged away, and never merged across, because its whole purpose is to hold a position.
Adjacency admits nothing between the two runs, self runs included. Two foreign runs fused over it
would put a property's last writer on the wrong side of this session's own. This loses order between
two foreign runs and nothing else. It loses no change, no property and no value. So it never arms
`gap`. It degrades an id smoothly back toward the pure-collapse answer, oldest history first. That is
the part a reader is least likely to be asking about. Only the runs view reports the flag, and the
loss is visible there. The folded view is unaffected by construction.

#### Subtraction at ingest — each consumer drops its own

The server's own writer is `sessionIdentity.current() ?? '_unattributed'`, the same value the count
mirror keys its file on. For every arriving record the server resolves that writer to its bit
through the frame's `writers[]` table. A server whose writer is absent from the table holds no bit
and subtracts nothing. That is the correct answer. It caused none of this frame.

| This server's bit | Node `create` / `delete` | Node `update` (`PROPERTY_CHANGE`) | style records | `page` slot |
|---|---|---|---|---|
| in `by` | **drop → self run** | **drop → self run** | **drop → self run** | **drop** — the slot already held is left as it was |
| in `rf`, with `by` naming another writer | keep | **keep whole** | n/a (`rf` is node-only) | n/a |
| in `rf` only, `by` empty | keep | **subtract** `CASCADE_PROPS` from `props[]` and the matching keys from `set`; the subtracted names go to a self run; drop the run if nothing survives | keep | n/a — a page's closure is empty |
| in neither | keep | keep | keep | keep — replaces the slot |

A kept record folds into the id's last run when its `WriterKey` matches. It opens a new run when the
key does not match. A self run's key matches nothing. So a foreign record arriving after one always
opens a new run. The server never reports a dropped record as a change to anyone. But the record does
not vanish. The buffer appends what it touched to the id's history as a self run, position and all
(below). Dropping a run's whole `props` by cascade subtraction removes the run, not the entry. The
earlier runs of that id are untouched. The subtracted names still land in a self run at that
position.

The `select` slot appears in no row. It carries no id and therefore neither mask (see The change
record). So the server always keeps it. It always replaces the slot. The server strips both slots'
masks as it stores them. That is what makes the drain's records mask-free by construction rather than
by a later filter.

Read one session at a time, this is the same rule a lone session sees. Four things follow, and each
is a deliberate consequence rather than a side effect:

- **Subtraction, not whole-record drop, still.** `PropertyChange.properties` is an array, and one
  batch can carry another party's cascade and a rename on the same node. Dropping the whole record
  on a partial match silently loses the rename. Subtracting the matched names and keeping the
  remainder is strictly more honest, and it costs nothing. The server evaluates it against this
  reader's closure. So it cannot discard a cascade that is news to somebody else.
- A cascade is noise to its causer and news to a session that did not cause it. A node moved by
  A's reflow reaches B as a plain geometry `update` whenever B's bit is in neither mask. B's snapshot
  of that node's position has genuinely gone stale. So telling B is right. Telling A would report
  A's work back to A. Where B's own closure also holds the node, the news is lost to B as well. That
  is the overlap residual in Limitations.
- An explicit write by somebody else outranks a cascade explanation. Reflow closures overlap. Two
  sessions working in one auto-layout parent each hold every child of it in `rf`. So a node A
  deliberately resized carries B's `rf` bit as well. If B subtracted there it would lose a named
  write to a cascade it merely could have caused. That is silence, on the most natural shape of
  multi-agent work. So a reader subtracts only when it is the sole available explanation. That is
  its bit in `rf` and no other writer in `by`. The design's fail direction applied to the cell where
  two writers meet, and it costs nothing but the extra test.
- Ingest is where the drop is cheap, and what it leaves behind is a position and names. The
  dropped record never becomes a foreign run. So `pendingCount`, the count mirror and everything the
  drain reports as a change still only ever see foreign work. What it leaves is a self run holding
  the names it touched. That run carries no values, no `type`, no `props` and nothing that renders.
  So a session's own build costs its own buffer a set of short strings per node it touched, rather
  than a history of it. The position is not an extravagance. It is the difference between a fold
  that can say *your write was superseded* and one that says it when the opposite is true.

#### `mine` — the evidence that a write landed

Subtracting a session's own writes is what makes the change feed answer *what changed that I did not
cause*. It is also what would make the superseded-versus-never-landed question unanswerable. That is
because the subtraction throws away precisely the evidence a reader needs about its own write. So the
drop leaves a residue in place. For every record it discards as this session's own, the buffer
appends a **self run** to that id's history. The self run holds the record's changed property names.
For a structural op it holds the literal `create` / `delete` / `style_create` / `style_delete`
instead. The entry's **`mine`** is the union of those names across its self runs, and it is what the
drain carries.

The residue is a run and not a side-set because the question is about order, and a set has none.
A session that wrote `x` after the user did is current on `x`. A session that wrote it before is
superseded on `x`. The names involved are identical, and only the position tells the two apart. A
side-set would answer the second case and get the first exactly backwards. It would report the
user's older value as current. It would call this session's live write superseded. That is a worse
failure than the ambiguity the run model exists to remove.

- It is proof of landing, not of intent. The buffer builds `mine` from `documentchange` records. The
  runtime fires those only for changes it actually applied. A property in `mine` therefore says *this
  session's write to it reached the document*. A record of the command dispatched could not say that.
  That is the whole value of deriving it here rather than from the tool call.
- The folded projection is the collapse algebra, then a suppression. The foreign runs fold left to
  right under the across-boundary table exactly as they would with no self run present. What the self
  runs then decide is which of that result still reaches the reader. They decide it on position
  alone.
- Per property, the last run that carried it wins. If the last run carrying `p` is foreign, `p`
  stays in `props` and `set[p]` keeps the folded value. `p` in `mine` then means this session's
  earlier write to `p` landed and was superseded. That is the worked failure, answered. If the last
  run carrying `p` is this session's, `p` is dropped from `props` and `set` entirely. This session's
  own value is the current one. There is no foreign change to report on `p`. Reporting a stale
  foreign value for it would be the bug.
- Existence is one dimension for the whole id, decided the same way. If the last run whose op is
  `create` or `delete` is this session's, the id's existence is not news to the reader. The folded
  `op` then degrades to `update`, and carries whatever properties survive the rule above. Otherwise
  the table's answer stands. A folded `create` or `delete` carries no `props` and no `set`, as it
  never does.
- The folded `mine` carries only what the record reports on. That is the names it shares with
  `props`, plus any structural literal it holds. A property in `mine` that no foreign run overwrote
  raises no question. So naming it would spend tokens to say nothing (**principle 7**). The structural
  literals stay unconditionally, because they are what pairs with `op`. The runs view is unnarrowed.
  Each self run carries the names it caused.
- An entry with nothing left to report becomes a shadow. When the suppression has degraded the
  folded `op` to `update`, and left no property standing, the entry's runs are dropped. Its `mine`
  is kept. That is not a special case but the same rule reaching zero. The reader's own work is
  current on everything the entry held, so there is no change relative to it. `pendingCount` falls
  with it.
- Absence is not a negative. `mine` missing a property means the buffer holds no evidence. That
  absence is usually "the write never landed". It is sometimes eviction, overflow, or a write that
  predates this buffer. It is evidence in one direction only, and Limitations says so.
- Cascade names are included, undistinguished. The server subtracts a property from a run because
  this session's reflow closure holds it. That property enters the self run like any other. The claim
  *this session caused this property's value here* is true whether the session named the property or
  merely re-flowed the node. Splitting the two would cost a field to answer a question with no
  different action behind it (**principle 7**).
- Vocabularies do not collide. No `NodeChangeProperty` or `StyleChangeProperty` has the name `create`
  or `delete`, so one flat list carries both ops and property names without ambiguity.

A shadow entry is an entry with `mine` and no foreign runs. It is invisible to `pendingCount`, to
the count mirror and to `changes[]`. It exists only to answer a later foreign change on the same id.
It survives a drain, because it is not a change. Draining it would consume the answer while the
question is still open. `BUFFER_CAP` bounds it, and releases it first (see Bounding).

`src` labels the residue. Another session caused a run whose `WriterKey` is non-empty. An empty key
means the user, or something the attributor could not resolve. The drain renders that as
`src: 'agent'` and nothing finer. Another session's id is an opaque value the reader cannot act on.
Expanding it per record would spend wire on a distinction without a decision behind it (**principle 7**). The
drain therefore derives `src` from the key at drain time, rather than storing it. That is what keeps
the key private and the label cheap.

On the folded view `src` is conjunctive. It is present only when every foreign run that contributed
to the record carried it. Self runs contribute nothing to the record and nothing to the label. So
they neither set it nor clear it. Values fold last-writer-wins because a property has one final
value. The label does not, because it drives care rather than content. A record that read
`src: 'agent'` while the user had also edited the node would under-warn on the one axis this design
refuses to under-warn on. So a node touched by both another agent and the user reads as unlabelled.
It degrades toward *the user may have done this*. The cost is real and bounded. The drain can report
a foreign agent's write without its label whenever a user edit shares the record. A reader that needs
the per-run answer asks for `detail: 'runs'`. Each run there carries its own `src`, and the
alternation is visible. That alternation includes this session's own place in it.

#### Collapse algebra — total, and it takes the writer as an argument

Both the Figma plugin's accumulator and the server buffer apply this algebra per id. The arriving
record's writer decides which table applies. A record whose writer matches the last run's writer
folds under the within-run table. A record whose writer differs from it opens a new run. The tables
below say the result of a fold across those runs, when the drain projects them down. Both tables
are over foreign runs. A self run is not an operand. It takes its place in the order. It then
decides, per property and once for existence, which foreign runs still reach the reader (see
`mine`).

Within a run, rows are the run already held, and columns are the arriving record:

| held ↓ / arriving → | `create` | `update` | `delete` |
|---|---|---|---|
| *(none)* | `create` | `update` (props, set = arriving) | `delete` |
| `create` | `create` | **`create`** (props, set dropped) | *(cancel — remove the run)* |
| `update` | `create` (props, set dropped) | **`update`, props = UNION, set = LATEST per property** | `delete` (props, set, name dropped) |
| `delete` | **`create`** (undo/redo restores the same id) | `update` (props, set = arriving) | `delete` |

Across a run boundary, the folded projection applies left to right over the id's runs. It is the
same table with one cell amended. The amendment is the whole reason the writer is an argument:

| earlier run ↓ / later run → | `create` | `update` | `delete` |
|---|---|---|---|
| `create` | `create` | `create` (props, set dropped) | **`delete` — never cancel** |
| `update` | `create` (props, set dropped) | `update`, props = UNION, set = LATEST per property | `delete` (props, set, name dropped) |
| `delete` | `create` | `update` (props, set = later run's) | `delete` |

- `create → delete` cancels within a run and never across one. Under one writer inside one
  unbroken stretch, a node that appeared and vanished is a node no reader can have seen. The
  cancel is the economy that keeps a transient scaffold out of everyone's buffer. Across a writer
  change the same cancel is a lie by omission. One party created the node, another destroyed it, and
  the party whose work was undone learns nothing. It is also unsafe in general. A reader can have
  read the node in between, so an id it holds would be silently gone. The run boundary is what
  makes the safe answer cheap to detect. Cancelling only inside a run pays for it with an occasional
  `delete` on an id the reader never knew, and the reader ignores it. That is over-reporting, the
  accepted direction.
- An entry that loses its last foreign run does not become nothing. Cancelling the only foreign
  run leaves the entry holding just its self runs and their `mine`. That is a shadow, still able to
  explain a later foreign change on the same id. The buffer removes the entry outright only when
  there is no `mine` to keep. `pendingCount` falls either way, because a shadow was never counted.
- The order tells the creator. The table does not. When this session created the node, its own
  `create` became a self run. The last existence-changing run is another writer's `delete`. The
  drained record is `op: 'delete'` with `mine: ['create']`. It says *the node you built has been
  deleted* in one record. The mirror case reads out of the same rule and reads differently. When
  another session created the node and this one deleted it, the last existence-changing run is this
  session's. So the id's existence is not news, nothing survives, and the entry is a shadow. That is
  silence, which is correct, because there is no node left to act on. A record announcing one as
  newly created would send the reader to an id that will not resolve. The generic mechanism answers
  both, so the table carries no creator-aware cell.
- `update → update` merges `props` by UNION, never latest-wins. A rename followed by a move must
  not lose `name`. A set union is the only merge that cannot lose a changed-property name. `set`
  merges latest-wins per property, for the mirror-image reason. A property has one final value.
- `create → update` drops `props` and `set`. The reader never saw the node and re-reads it whole.
  So a changed-property list on a create is meaningless. A value list on one is meaningless and
  expensive.
- `name`, `type`, `pg` and `fr` on a merge take the latest defined value. A `delete` clears `name`,
  and `RemovedNode` has none. A `delete` leaves `pg` / `fr` at whatever an earlier run established,
  because a delete can never locate itself.
- `src` survives a fold only if every contributing foreign run carried it (above). In the Figma
  plugin's accumulator the equivalent field is the pair of writer masks. There a fold within a run
  is instead a union. The Figma plugin combines causes. The server combines what is left after its
  own cause is removed. The two directions are not the same operation. The accumulator holds no self
  runs at all. It subtracts nothing, so every run it builds is a foreign run to somebody.
- Styles use the identical tables over `style_create` / `style_update` / `style_delete`, with
  `props` drawn from `StyleChangeProperty`. Separate maps hold node and style ids. The id
  spaces are distinct, and a collision between them would be a silent corruption.
- The tables specify the cells that "cannot happen" (`update → create`, `delete → update`) anyway.
  Event reordering is possible, and a table with holes is a spec that says nothing at the moment it
  matters.

#### Baseline lifecycle

A baseline opens when the server successfully joins that file's channel. That join is the auto-join
inside the file gate, or an explicit connect. That is the only event that makes the server a
recipient of the file's broadcasts. So it is the only event that can start a continuous history.

- On open the server creates the buffer empty, with `state: 'no_baseline'`. It seeds the buffer's
  `epoch` from the registry entry the file gate already resolved. Seeding is what anchors the buffer's
  history to a known connection from the first moment. Without it the first genuine user edit
  would arrive against a `null` epoch. The server would read that edit as a reconnect. That would
  force a full re-read on every file's first real change.
- `state` clears to `'ok'` only on a drain that (a) empties the buffer and (b) has an established
  `epoch`. A buffer that has never been anchored to a connection can never report `ok`, however many
  times it is drained. This is the rule that stops an empty-and-unwatched buffer from claiming a
  continuous history. Empty means no foreign run remains. Shadow entries survive a drain and do
  not hold the state open. That is because they record what this session did, and never what it is
  owed.
- Re-joining after a close does not open a clean baseline. Opening a baseline for a file that
  already has a buffer preserves the buffer and its state. Every server-side disconnect has
  already marked it broken.
- For a never-saved file a Figma plugin reload presents as a different `fileKey` entirely. The server
  creates a new buffer for it, at `no_baseline`. The old buffer and its count file are orphaned.

#### The two broken-baseline states

A drain reports a state that is not `ok` whenever the buffer's continuous history is not trustworthy.
Never a silent gap while claiming `ok`. The two values differ in what they oblige, which is why they
are not one value:

| State | Meaning | What it obliges |
|---|---|---|
| `no_baseline` | The change feed has no history for this file. The server has only just started watching it, or has never received a frame from the Figma plugin's current connection. Nothing is known to be wrong. Nothing is known at all. | Nothing beyond the reads the agent was going to make anyway. The snapshot it is about to take is the baseline. |
| `gap` | The change feed had a history and lost part of it. A snapshot the agent already holds may straddle the hole. | Re-read what it already holds before acting on it. |

| Arm | Resulting state | Detected by |
|---|---|---|
| Buffer just opened, or never anchored to a connection | `no_baseline` | buffer created without frames on the current epoch |
| Plugin reconnect | `gap` | incoming `meta.epoch` ≠ the buffer's `epoch` (in-band via the opening flush; also visible as a changed registry `epoch`) |
| Relay frame drop | `gap` | `meta.seq` gap for the current epoch |
| Plugin-side accumulator overflow | `gap` | `params.overflow === true` |
| Server-side buffer overflow | `gap` | `BUFFER_CAP` reached its **last** stage and evicted a distinct id (the earlier stages lose no change and arm nothing — see Bounding) |
| Server↔relay socket close | `gap` | the client socket closed → arm on **every** open buffer |
| Watchdog death | `gap` | the command-liveness watchdog dropped this file ([[figma-bridge/docs/specs/connection-liveness|connection-liveness.md]]) |

There is deliberately no `truncated` flag on the state. Any dropped change makes the whole drain
`gap`, because there is no partial-but-authoritative history. Response truncation is a different
thing, and the drain's own `truncated` field carries it.

Outside these arms the drain is `ok` and authoritative for what the change feed can see. It is still
a hint (see Limitations). "No silent gap" holds while the connection is continuous. The drain
reports every detected disconnect, and hides none.

#### Drain-on-read

`pull_changes` returns buffered records, and removes exactly the records it returned. So there is
no cursor. Everything unretrieved is new, and the buffer is the position. `pull_changes` removes an
entry it returns with all its runs, self runs included. A partial drain of one id's history would
leave a fragment whose first run is not the first run. The entry's `mine` stays behind, because a
shadow is not a change and the question it answers outlives the answer. Dropping the positions costs
nothing. The drain has reported every run the entry held. So any foreign run arriving afterwards is
necessarily later than everything `mine` records. Consequences, accepted deliberately:

- *Single consumer per buffer.* Fine. Each session has its own buffer.
- *Mid-turn gap.* The next drain returns the edits the user makes after a drain. The agent re-drains
  before a critical batch if it needs the freshest view.

### Tool surface — `pull_changes`

Serves intents 9, 11, 14 and 18.

```ts
// params
{
  fileKey:    string,   // required (principle 3)
  limit?:     number,   // max ENTRIES this call returns; default DRAIN_LIMIT (100)
  detail?:    'folded' | 'runs',   // default 'folded'
  sessionId?: string,   // reserved, hook-injected — do not set
  agentId?:   string,   // reserved, hook-injected — do not set
  agentType?: string,   // reserved, hook-injected — do not set
}

// success
{
  changes:   DrainedRecord[],                    // masks spent at ingest; may carry `src`
  truncated: boolean,                            // more remain — call again
  remaining?: {                                  // ONLY when truncated (see Bounding)
    total:  number,                              // entries with at least one FOREIGN run still
                                                 // buffered after this call — the same population
                                                 // pendingCount counts; shadows never appear
    frames: { fr: string, pg?: string, name?: string, n: number }[],  // biggest first, capped
    other:  number,                              // entries no frame bucket could hold: the
                                                 // unlocatable, and everything past HOTSPOT_CAP
  },
  state:     'ok' | 'no_baseline' | 'gap',
}
```

#### Two tiers of detail

`detail` decides only what crosses the wire. The buffer holds runs either way.

- **`'folded'` (the default)** returns one entry per id with the runs projected down. That entry
  carries one `op`, the union of `props`, the last value per property in `set`, and a conjunctive
  `src`. This is the answer to *is my snapshot stale, and what is it now*. Almost every drain asks
  that question. That question does not want the story.
- **`'runs'`** returns the same entries carrying `runs[]` instead. The runs come oldest first. Each
  run carries its own `op` / `props` / `set` / `src`. This is the answer to *how did it get here*.
  It says whether a value the agent wrote survived. It says who set the value that is there now. It
  says whether a node was fought over. It costs more tokens per entry, and a reader asks for it
  deliberately.
- A self run renders as a position and nothing more, `{src: 'self', mine: [...]}`. It carries no
  `op`, no `props` and no values. It is what makes the alternation legible to the one reader who
  cannot see it any other way. Without it a node this session and the user took turns on would
  look, in runs mode, exactly like a node the user edited alone.
- The context slots ignore `detail` entirely. `page` and `select` are latest-wins values rather
  than histories. So they have no runs to report, and they render identically in both modes,
  keeping their `op`. The exclusion of `op` / `props` / `set` / `src` in favour of `runs[]` is a
  rule about node and style entries only.
- `mine` rides both, because the superseded-versus-never-landed question is the one a folded reader
  most needs answered, and the one folding would otherwise destroy. A folded record with
  `props: ['x']`, `set: {x: 20}` and `mine: ['x']` says *your write to `x` landed and someone has
  since set it to 20*. That pairing appears in the folded projection only when a foreign run really
  did follow this session's. So the reading holds without the reader asking for the history.

The design refuses `runs` as the default. The story is longer than the answer on every entry. A
surface governed by **principle 7** must not charge every drain for the case the run model exists to answer.
Making that case reachable is what the model is for, and the default stays the cheap question.

Every mutation the drain returns is a change this session did not cause. The buffer subtracts its
own at ingest, so the guarantee is structural rather than a promise the tool makes. The `select`
slot is the one exception, and it is exempt for a stated reason. It has no id to attribute on (see
The change record), so it may describe this session's own selection. A record may carry
`src: 'agent'`, meaning another session on this file caused it. Its absence means the user caused
it, or that the change could not be attributed. The drain exposes nothing else about the other
session. It reports *what changed and roughly by whom*, never a roster. The tool carries no opinion
about what to do with a co-agent (**principle 9**).

`mine` is the one thing the drain says about this session's own work. It is not an exception to the
rule above. It names properties, never changes. A drained record still reports only what somebody
else did. `mine` says which of those properties this session had also written. So the reader can
tell a superseded write from one that never landed. `mine` never carries values. The session knows
what it wrote. `mine` never adds an entry, so a node only this session touched stays absent.

The wire-level masks (`by`, `rf`), the frame's `writers[]` table and the buffer's `WriterKey` do not
appear here. They are transport between the Figma plugin and the buffer, spent at ingest. Session
ids in the agent's context would cost tokens for an identifier the agent has nothing to do with
(**principle 7**).

`changes` is ordered. Node entries come in buffer-insertion order, then style entries, then the
`page` slot, then the `select` slot. Within an entry, runs come oldest first. Entries count against
`limit` in that order. So a truncated drain returns mutations first and context slots last. The
slots are latest-wins and lose nothing by waiting.

**Bounding (principle 13).** Three numbers do three different jobs and are decoupled:

- **`limit`** is the entry bound. It caps how many ids one call puts in the agent's context. The
  continuation handle is simply calling again, because consumption is the position. This is what principle 13
  asks for: resumable pieces, not one flood. It counts entries in both detail modes, so the bound
  stays comparable while a runs-mode entry is the larger one.
- **`DRAIN_VALUE_BUDGET`** is the byte bound, and it exists because a values-carrying entry has a
  size a count cannot capture. It is spent the way `RECORD_VALUE_BUDGET` is, one layer up. Entries
  are considered in ascending serialized size of their values, with ties broken by their position in
  `changes`. Each entry keeps its `set` while the budget holds. The rest render `props` without
  `set`. The same reason applies. The budget answers the most entries per byte, and the tie-break
  makes the outcome deterministic and therefore testable. Allocation order is not render order.
  `changes` stays in the order stated above, so `limit` and truncation are unaffected by which
  entries kept values. No entry is ever dropped for it. The response degrades to names-only, which
  is the record the design carries when it can carry nothing better. The reader re-reads. A budget
  that dropped entries instead would trade a reported change for a reported value. That is the wrong
  way round.
- **`BUFFER_CAP`** is the memory bound, and it bounds runs, plus shadow entries. A run is the unit
  that costs memory, and a shadow is the unit that costs it invisibly. It destroys state
  rather than paging it, so it can never be the principle 13 mechanism. The design chooses it as a multiple
  of `limit`, large enough that ordinary editing never trips it. It degrades in three stages, and it
  spends order before it spends changes:

  | Stage | What goes | Baseline |
  |---|---|---|
  | 1 | shadow entries, longest-untouched first | untouched — a lost shadow costs an *explanation*, never a change, so arming `gap` over one would oblige a full re-read to recover a label |
  | 2 | merges of adjacent foreign runs on the ids holding the most, oldest first (`merged`) | untouched — order is lost, no change is |
  | 3 | the oldest distinct id, once no entry has two adjacent foreign runs left | **`gap`** — a change has been destroyed |

  Only stage 3 is a loss of a change, and only stage 3 arms the baseline. Reaching stage 1 or 2 is a
  buffer under pressure telling the reader less about *how*. Reaching stage 3 is a buffer that can no
  longer be trusted about *what*. That is a different claim, and it gets the different state.

A truncated drain returns a prefix and a map. A thousand-record backlog returned a hundred at a
time is not actionable. That is ten more calls to learn what one re-read would have told the agent.
So when `truncated` is set the response also carries `remaining`. `remaining` holds the count still
buffered, and per-frame counts over the locator each entry carries (see The locator). Those counts
come biggest first, capped at `HOTSPOT_CAP` buckets. `other` absorbs both what the drain cannot
bucket and what the cap excluded. Those are styles, every entry with no locator to bucket by, plus
every locatable entry whose frame fell past `HOTSPOT_CAP`. So the counts always close: `total` = Σ
`frames[].n` + `other`. Deletes are the commonest unlocated class but not a synonym for it. A delete
that inherited a locator buckets like any other entry (see The locator). A map whose numbers do not
reconcile is a map a reader cannot act on. `total` counts the same population `pendingCount` counts.
That population is entries holding at least one foreign run. So shadow entries appear in neither
`total` nor any bucket. `total` after a drain equals the `pending_edits` the presence block will
render from the same buffer. In practice a bucket carries only its id. The drain reads `name` from
what the buffer still holds after it removed the prefix. A frame's own entry is normally IN that
prefix. The map is a list of places to look, not a legible summary. A bucket carries `name` when the
buffer already holds one for that `fr`. The buffer holds one when an entry exists for the frame
itself and its `name` is set. The name is free where available and absent otherwise. It is never
worth an extra read. That is a map of where to look. It is what lets the agent take the sensible
response to a flood. That response is to re-read the affected region, instead of consuming the list
to learn where the region is.

The drain keeps the prefix alongside the map rather than replacing it with the map. A drain that
overran its limit by three records would otherwise return a map and no changes. That would oblige a
second call to learn anything at all. The first entries are real changes whatever their number. So
truncation returns both: the records that fit, and a mechanical count of what did not fit.
Mechanical is the operative word. `remaining` buckets by ancestor id and counts. It never says what
the changes mean (**principle 1**). *"142 changes under `12:7`"* is a fact. *"the header was redesigned"* is
an interpretation the change feed does not make.

State survives truncation. Every drain reports `state`, and a broken state clears only on a drain
that leaves the buffer empty. A truncated drain can therefore never downgrade `gap` to `ok`.

| Result | When |
|---|---|
| `{changes, truncated, remaining?, state}` | a buffer exists for `fileKey` |
| `{changes: [], truncated: false, state: 'no_baseline'}` | `fileKey` matches an available file but no buffer exists — the server has never watched it. The call does **not** create a buffer and does **not** join: a read must not have a join as a side effect, so this answer repeats until a real join opens a baseline. |
| `INVALID_PARAM` | `fileKey` missing or empty, or `detail` outside its two values |
| `WRONG_FILE` | no buffer exists for `fileKey` **and** no available file matches it — the ASK error, listing `available[]` (**principle 3**: never guess) |

`pull_changes` does NOT return `DISCONNECTED`, `INCOMPATIBLE`, or `TIMEOUT`, and it never
auto-joins. It dispatches nothing to Figma. It drains the server's own memory. Routing it through
the command gate would be wrong three ways:

1. It would return `DISCONNECTED` whenever the availability registry is empty. That would make
   already-captured records unreachable. The server always drains a buffer that exists, whatever the
   file's current liveness. The disconnect that ended the session has already marked the baseline
   `gap`, which is the honest answer.
2. It would auto-join a channel as the side effect of a read that needs no channel.
3. The liveness watchdog arms per dispatched command
   ([[figma-bridge/docs/specs/connection-liveness|connection-liveness.md]]). Nothing is in flight, so
   there is no hang for it to shorten. Citing it would be describing a failure that cannot occur.

Bypassing the liveness gate is not a **principle 3** exemption. Principle 3's fail-loud-and-ask clause binds commands
dispatched to a file. `pull_changes` dispatches none. It does carry one principle 3 obligation, which is
never to guess which file the agent meant. `WRONG_FILE` discharges that obligation.

**Registration.** File-addressed tools reach `server.tool` only through `registerFileTool`, which is
compile-enforced to run the command gate. `pull_changes` needs the same identity handling (`fileKey`
plus the reserved headers) with a different gate. So it registers through a third, explicitly named
path. That path is a sibling of the file and session wrappers whose calls
[[figma-bridge/docs/specs/tool-surface|tool-surface.md]] counts as the exposed surface:

```ts
type BufferContext = { fileKey: string; feed: ChangeFeed }

const registerBufferTool = <S extends ZodRawShape, R>(
  server: McpServer,
  client: FigmaClient,
  feed: ChangeFeed,
  name: string,
  schema: { shape: S },
  handler: (params: BufferHandlerParams<S>, ctx: BufferContext) => Promise<R>,
): void
```

The wrapper validates `fileKey`. It records the session identity (below). It resolves the buffer. On
a miss it consults the availability registry once, to choose between the `no_baseline` answer and
the `WRONG_FILE` ask. It strips the identity fields out of the forwarded params exactly as the file
wrapper does.

**Naming and shape.**

- A **consumption verb**, not `get_*`. It mutates server state on read. The read is a queue pop, and
  it is not idempotent. A second immediate call returns an empty `ok`. So a `get_` prefix would
  falsely imply an idempotent read (**D5**, principle 4).
- The envelope is `{changes, truncated, remaining?, state}`. That is the bounding contract (`limit` +
  `truncated`) with three deliberate differences. The payload is named `changes` because these are
  events, not results. There is no `cursor`, because a destructive drain has no position to resume
  from. The buffer's remaining contents are the cursor. Truncation carries a **receipt**,
  `remaining`, because what is left of an event backlog has a shape worth reporting. What is left of
  a query result does not. It is the **third output shape** under D1, alongside list reads and tree
  reads ([[figma-bridge/docs/specs/tool-surface|tool-surface.md]]).
- It is a **non-facade meta-tool** and must not inflate the facade count.

**Relationship to current-state reads (principle 4).** `select` / `page` records report events ("the user
just changed selection/page"). That is a different concept from the current-state reads that return
the selection or the page list. They coexist without violating "one concept, one name".

### Count mirror

Serves intents 13 and 16.

The `UserPromptSubmit` hook runs in the Claude Code session as a separate process, and it cannot
read the server's memory. The server therefore mirrors the count and the state to disk. It never
mirrors the records.

#### Path and the shared sanitizer

```
$FIGMA_BRIDGE_CHANGES_DIR                            (default: ~/.figma-agent-bridge/changes)
  └── <sanitizeKey(fileKey)>/
        ├── <sanitizeKey(sessionId)>.json
        └── _unattributed.json                       (the degrade — see Fallback)
```

This spec defines the `fileKey` sanitizer that three specs refer to. The sanitizer is a pure
function, and its result is a path segment with no extension. So one function serves both a
directory name and a file stem:

```ts
// packages/shared/src/paths.ts
export const sanitizeKey = (key: string): string =>
  key.replace(/[^A-Za-z0-9_-]/g, '_')
```

- The component index derives its filename from it: `` `${sanitizeKey(fileKey)}.json` ``
  ([[figma-bridge/docs/specs/component-index|component-index.md]]).
- The same function sanitizes `sessionId`. It is untrusted platform input interpolated into
  a filesystem path.
- `_unattributed` is a fixed point of `sanitizeKey`. No session id in the platform's UUID format can
  sanitize to it. So the sentinel cannot collide with a real session's file. That guarantee is a
  property of the id format, not of the sanitizer. The same literal is the reserved **writer** name a
  frame's `writers[]` may carry, for the same reason and with the same collision argument. It is one
  degrade, named once.
- The presence hook cannot import TypeScript, so it pins an equivalent shell expression instead.
  That expression lives with the hook, in
  [[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]]. The locale it must be run under
  lives there too. The checked-in fixture table lives there too. That table holds the two
  implementations together over the ASCII alphabet real keys are drawn from.
- Both the server and the hook honour `$FIGMA_BRIDGE_CHANGES_DIR`. A hardcoded directory on one side
  of a two-process contract is a drift waiting to happen.

#### Record

```ts
{
  schema:       1,
  fileKey:      string,          // the unsanitized addressable identity, for debuggability
  writer:       string,          // genId('srv') — the writing PROCESS, not a change's writer
  pendingCount: number,          // entries holding at least one FOREIGN run — distinct changed things
  state:        'ok' | 'no_baseline' | 'gap',
  updatedAt:    number,          // epoch ms
}
```

`writer` here names the process that owns the file. It exists only for the adoption check below. It
is not the per-change writer of the attribution model, which never reaches disk. The count already
has attribution folded into it. The buffer subtracted this session's own records on the way in. So
`pendingCount` is *things changed by anyone but this session*. The session it is relative to is the
one in the file's own name.

The file carries an explicit state field rather than overloading `pendingCount: 0`. Overloading `0`
is precisely what makes a broken baseline unobservable. Every arm leaves the buffer empty. The count
mirrors `0`. The block renders `"nothing changed under me — safe to act"`. A drain gated on `> 0`
never runs. Two facts need two fields, and they are the same two the drain returns. So the block
mirrors the tool envelope exactly.

A missing file is not `0`. Three states are distinguishable, and all three are meaningful:

| On disk | Meaning | Block |
|---|---|---|
| no file | no signal for this session × file — the feed is not running, or the server has not joined | both fields **omitted** |
| `{0, ok}` | baseline continuous, nothing pending | `pending_edits: 0` |
| `{N, state}` | N distinct things changed; baseline good or broken | `pending_edits: N` (+ `pending_edits_state` when not `ok`) |

#### Write triggers

Writes are atomic (write `.tmp`, then rename). That is the same discipline the presence hook uses
for its own state.

| Trigger | Timing |
|---|---|
| baseline open | **immediate**, `{0, no_baseline}` |
| `pendingCount` `0 → positive` | **immediate** (leading edge — a fast edit-then-Enter must not read a stale `0`) |
| `state` changes | **immediate** |
| server-side disconnect arm (socket close, watchdog) | **immediate**, for every affected file |
| `pendingCount` positive → positive | debounced (`COUNT_DEBOUNCE_MS`, trailing) |
| drain | **immediate** |

The full log stays in memory. Only the count and state touch disk.

#### `sessionId` at write time

The server keys the count-file path on the Claude Code `session_id`. The identity `PreToolUse` hook
injects that id into each MCP call's arguments. But a push carries no `sessionId`. A push is
unsolicited and broadcast, so a frame-level sender identity would be meaningless. A push is also
what causes the count-file write. A per-call read of `sessionId` therefore never evaluates on the
write path.

The server closes this by remembering the identity. It uses the session-identity cache
[[figma-bridge/docs/specs/request-envelope|request-envelope.md]] requires as defense-in-depth. That
cache is sound because the server is 1:1 with a Claude Code session:

```ts
// packages/server/src/session-identity.ts
export const sessionIdentity = {
  /** First non-empty id wins for the life of the process; later values are ignored. */
  remember(id: string | undefined): void
  current(): string | undefined
  /** Fired once, when the first id is remembered. */
  onAdopt(cb: (id: string) => void): void
}
```

Every tool-registration wrapper calls `remember`. The count writer keys on
`sessionIdentity.current() ?? '_unattributed'`.

**One identity, two uses.** That same expression is the writer the buffer subtracts at ingest, and
it must be. A server that filed its counts under one identity while discarding another session's
records would report a number it did not compute. The two are one lookup, so they cannot drift.

A buffer can exist before its server has an identity, and that window is not a hazard. It is
reachable. The session-addressed wrappers do not `remember`, because their schemas do not carry the
injected `sessionId`. An explicit `connect` still joins the channel and opens a baseline. So a
buffer can ingest frames while `current()` is still undefined and its writer resolves to
`_unattributed`. That is the right writer for it, not a placeholder. A server with no identity also
sends no `sessionId`, so the commands it issued in that window were stamped `_unattributed` at
source. Subtracting that writer discards exactly its own work. Two consequences follow and both are
benign. The user's edits are never at risk. They carry no writer at all, so `by` is empty and no
reader subtracts them. Being unattributed is not the same as being attributed to `_unattributed`.
And subtraction is destructive where the count file's name is repairable. So the one record this
window can wrongly discard is a concurrent unattributed peer's. That is the residual Fallback
already states. It is reached the same way, and it is no wider for being reached here.

Adoption then flips the writer, and the pre-adoption records still in flight cease to match it. A
server that dispatched before adopting sees that work returned to it as foreign. That is a false
nudge, bounded by retention, and on the accepted side.

**Adoption.** A session's first Figma tool call may come after the user has already edited. The
server has no id yet. It writes the sentinel at a nonzero count, then learns the id. On adoption the
store migrates. For each file directory it has written a sentinel into, it rewrites that sentinel's
content as `<sessionId>.json`. It also unlinks the sentinel. But it does both only if the sentinel's
`writer` field still matches this process. Without that check a concurrent unattributed session's
sentinel would be adopted and removed. With the check, migration never touches another process's
file.

**Lifecycle.** Two owners, because two kinds of file:

- The `SessionEnd` hook ([[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]]) runs per session
  with a native `session_id` and removes `changes/*/<sanitizeKey(session_id)>.json`.
- The sentinel has no session to end. The server unlinks its own sentinels on clean shutdown.
  Because a kill leaves them behind, a reader treats a sentinel older than `SENTINEL_TTL` as no
  signal at all (fields omitted). A reader decides staleness on `updatedAt`, not on existence.

On a route where the Claude Code plugin's hooks do not run, nothing is written and nothing is read.
The feature is inert there rather than half-working.

#### Fallback — no `sessionId` (unattributed, never a silent never-on — principle 10)

The server keys this degrade on presence, not source. It writes the session-agnostic sentinel when
it has never received a `sessionId`. Never receiving one is the observable signal that the injecting
hook is absent. The sentinel keeps the same record shape. A missing file reads as "no signal", so
without the sentinel the feature would be a silent never-on.

The hook finds no session-scoped file for its `session_id`. It falls back to the sentinel and
renders it identically, because under the always-on block the hook nudges nothing. It reports, and
the skill decides.

The degrade extends to attribution unchanged, because it is the same value. A command carrying no
`sessionId` opens its generation under `_unattributed`. A server that has never received one
subtracts that writer. A lone unattributed session therefore behaves exactly as a lone attributed
one. Its own writes are suppressed, and the user's are kept. That is what makes this a degrade
rather than a second design.

The two sides adopt at different granularities, and the asymmetry is deliberate rather than
unnoticed. The Figma plugin's writer is **per command**. It is whatever `meta.sessionId` that frame
carried. The server's writer is **sticky**, the first identity it ever saw. So a route where the
injector fires for some calls and not others stamps those calls `_unattributed` while the server
subtracts a real id. That session's own work returns to it as foreign. That is a false nudge, never
silence, which is why the sticky side is the one that can afford to be coarse.

Residuals, stated:

- Two concurrent unattributed sessions on one file are mutually invisible. They share the one
  writer name, so each subtracts the other's records as its own. That is the single-agent blind
  spot, exactly, confined to the routes where the identity hook is absent for both. This is the one
  place the design cannot see a second agent. It is the same shared-name problem as the sentinel
  count file below, reached through the same missing hook. Installing the identity hook removes
  both. Which routes those are is worth naming. `sessionId` reaches the Figma plugin only where the
  identity `PreToolUse` hook runs, which is the Claude Code plugin route
  ([[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]]). On the Desktop `.mcpb` and
  manual-MCP routes no hooks run at all. So every session there is `_unattributed`, and mutual
  invisibility is the normal case rather than an edge. The seeing-a-second-agent property is scoped
  to the hook-bearing install, and the fix for the others is the hook, not the change feed.
- Two concurrent unattributed sessions on one file share the sentinel, last-writer-wins. Either may
  adopt an id and migrate it away. That reads to the other as a transiently missing signal (fields
  omitted), restored on its next write. This is the shared path per-session namespacing exists to
  avoid, and it cannot be avoided in the degrade. The hook can only look for a name it can predict,
  and an unattributed session has no predictable name. The consequence is a mis-scaled or briefly
  absent count, never a data hazard. The value selects a count-file path and grants no access.
- **A stray agent-supplied `sessionId` with the hook absent** routes writes to a file the hook never
  looks for. That is a benign misroute in the single-session model.

### The presence block

Serves intents 4 and 13.

Two fields per file, both owned in *definition* here and in *rendering* by
[[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]]:

```yaml
figma_bridge:
  relay: connected
  online:
    - name: Design A
      fileKey: fk-a
      version: "0.3.0"
      current_page: "Icons"
      selected: 2
      pending_edits: 3                     # distinct nodes/styles changed outside this session
      pending_edits_state: gap             # only when the baseline is broken
  recently_offline:
    - name: Mockups
      fileKey: fk-c
      pending_edits: 5                     # captured before it went offline; still drainable
```

- `pending_edits` is always a number when present, and it counts distinct changed things, not
  actions. The block omits both fields together when no count file exists: "unknown, no signal".
- It means *changed by anyone outside this session*. The reading session is what "outside" is
  measured from. At the same instant the same file shows a different number to each session on it.
  That is because each session subtracted its own writes. That is not an inconsistency to reconcile.
  A staleness signal is only ever relative to a snapshot, and each session holds its own. The
  per-session count file, which serves multi-tenancy, is what carries it. The block reads the file
  named for the session whose turn it is.
- The session is the unit, not the individual agent. A session's subagents write under its
  `sessionId`. They carry their own `agentId`
  ([[figma-bridge/docs/specs/request-envelope|request-envelope.md]]). Attribution keys on the
  session. So a subagent's write is the session's own, and the server subtracts it like any other.
  This is the intended reading rather than a limitation of the key. A subagent acts for the session
  that dispatched it. Reporting its work back as a foreign change would report the session's own
  plan to itself. That is the same failure as reporting an agent its own writes, one level down.
  What lies outside is another session on the file, or the user.
- The block does not split the count by cause. One number, whether it is the user, another agent
  or both. The drain's `src` carries the distinction where there is room for it. Splitting it here
  would spend a field on every file every turn. That field would answer a question the agent asks
  only on the turns it drains (**principle 7**). The decision the block drives is the same either way: drain,
  or do not drain.
- `pending_edits_state` carries the same vocabulary as the tool (`no_baseline` / `gap`), so the block
  and the drain envelope name a broken baseline identically.
- The block never carries change records. The hook is a separate process that cannot read server
  memory. Signals here, records in the drain.

[[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]] owns when the block renders each field.
That includes the fields under `recently_offline`, where a file's buffer outlives its connection. It
also owns how the hook resolves count files it cannot open from inside its jq program. What the agent
does about them is tool usage under **principle 14**. The design-loop skill states it
([[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]] §6.1). The design fact it rests on is
the one this spec owns. The two broken states differ in what they oblige (see The two broken-baseline
states). That is why they are not one value.

### Integration with the component index

Serves intent 15.

Both subsystems consume `documentchange`. The server must mark the index stale only for
component-relevant changes, or every keystroke re-projects it. The change feed needs all change
types. One frame serves both, and an explicit boolean discriminates them.

- The Figma plugin computes `params.indexStale` in the same pass as the change feed. It uses the
  `INDEX_STALE_TYPES` gate that [[figma-bridge/docs/specs/component-index|component-index.md]] owns.
  The server marks the index stale only when it is `true`. Frame arrival is not the signal.
- The Figma plugin computes `indexStale` PRE-attribution, over the raw `documentchange` batch, on
  `change.node.type`. The change feed's `changes[]` answers a different question. Each consumer
  reads it through its own masks. Suppose the server derived the flag from what survived that
  reading. A session subtracts its own component writes, as it should. Those writes would then stop
  marking that session's index stale. A component it had just created would be missing from its next
  search. Staleness is about the index's agreement with the document, and every session's writes
  change the document. The flag is therefore attribution-blind by design: one boolean, true for
  every consumer, whoever wrote.
- Not a second command. A second command would carry a single boolean. It would double the Figma
  plugin's frame rate against the one token bucket the change feed is trying not to trip.
- Not re-derived server-side. The gate tests the changed node's type. The server would have to infer
  it from a record's `type`. That is a different predicate. It would silently change which edits
  refresh the index. It would also move a type set component-index owns into the server.

### Data flow

Serves intent 1.

```mermaid
flowchart TB
    subgraph Plugin["Figma plugin, per file"]
        L["documentchange / currentpagechange / selectionchange"]
        G["self-write attributor: writer-tagged generations, touched, reflow closure"]
        A["accumulator and flusher: records plus the writer table"]
        UM["UI stamps meta: fileKey, epoch, seq"]
        R["register frame carries epoch"]
    end
    subgraph Relay["relay"]
        REG["channel registry: epoch on /channels"]
        BC["broadcast to every other channel member"]
    end
    subgraph Server["MCP server, per session"]
        SUB["subtract my writer: drop by, subtract cascade on rf"]
        BUF["per-fileKey buffer: runs per id, shadows, slots, state, epoch"]
        CF["changes dir: count and state mirror"]
        IDX["component index markStale, gated on indexStale"]
    end
    subgraph CC["Claude Code plugin"]
        HK["UserPromptSubmit hook, always-on presence block"]
    end
    L --> G --> A --> UM -->|document_changed| BC
    R --> REG
    REG -->|epoch seeds the baseline at join| BUF
    BC --> SUB --> BUF
    BC --> IDX
    BUF -->|leading-edge count and state| CF
    CF -->|reads| HK
    HK -->|pending_edits and state| Agent
    Agent -->|pull_changes when pending or gap| BUF
    BUF -->|folded or runs, values, truncated, remaining, state| Agent
```

### Design constraints

Serves intents 5 and 6.

Figma Plugin API and architecture facts that shape this design:

- Events fire only while the Figma plugin runs. There is no background delivery. No document version
  number, revision, or mtime is readable. "Since last read" is inherently session-scoped.
- `documentchange` delivery is batched and unbounded. The runtime does not call the callback
  synchronously. It batches updates and hands them over on its own schedule. That schedule can defer
  a batch by seconds, long past the exit of the command that caused it. No documented ceiling
  exists, and none is establishable by measurement. That is because sampling the prompt case can
  never bound the deferred one. This is the fact that keys self-write membership on the command. The
  command is indifferent to how late its events arrive. Membership does not key on a time bound the
  delivery has to land inside.
- `origin: 'LOCAL'` includes the Figma plugin's own edits, and it carries no sender within them.
  That is why attribution is source-side rather than origin-based. That is also why the command has
  to be what names the writer.
- `PropertyChange.properties` is an array of `NodeChangeProperty`. Hence the subtraction rule,
  rather than a whole-record drop.
- A delete carries only `id` + `type` (+ `removed: true`) (`RemovedNode`). Hence `name` is
  best-effort and absent on delete. Hence the Figma plugin must capture a deleted node's structural
  neighbourhood before the delete.
- Node resolution is asynchronous, and the synchronous variant is deprecated and unusable under
  dynamic-page document access. The `documentchange` handler is synchronous, so the filter resolves
  no ids. Everything it needs is captured eagerly in the command path.
- A change hands over the node itself, not merely its id. So reading a changed property's current
  value is a property access on an object already in hand, rather than a resolution. Walking
  `parent` to locate the node is the same access. Both are available to the synchronous handler.
  That access can still throw. One such access is a read of a node on a page the runtime has not
  loaded. The value the access reads is the node's state at handler time. Batching can place that
  handler time after the event that reported it. Both facts are why values and locators are
  best-effort and fail toward absence.
- A removed node exposes no parent. That is the same fact that leaves `name` absent on a delete. So
  a delete event carries no locator of its own. The record of a delete can still inherit a locator
  from an earlier run of the same id in the buffer (see The locator). A deleted node's neighbourhood
  is knowable only if the Figma plugin captured it before the delete.
- Style changes are part of `documentchange` (STYLE_* subtypes). There is no separate `stylechange`
  listener. `documentchange` does not cover variable changes.
- A style's identity is its KEY, not its id string. The id a command returns and the id the
  event carries differ in their trailing segment. That segment is empty in the result (`S:<key>,`).
  It is the page id in the event (`S:<key>,<pageId>`). Only the key is stable, so self-write
  matching and collapse key on it. Node ids are exact and are never prefix-matched: `1:8` and `1:80`
  are different nodes.
- Inside an auto-layout frame a child cannot be freely positioned. A drag or an arrow key reorders
  it among its siblings. A user reorder therefore carries `parent` alongside the positional
  properties. `parent` is not a cascade property (`CASCADE_PROPS`, Plugin-side pipeline). So the
  ingest subtraction removes the positional properties of a reorder and keeps `parent`. A user
  reorder inside a reflow closure therefore survives as a structural change. One record can carry a
  structural change and a positional one together.
- Undo/redo restores the original id. `documentchange` may not fire reliably on undo/redo in
  some cases. That is a residual soft spot the re-read backstop covers.
- **Nesting rule:** creating or deleting a parent fires one change for the top-level node only.
  Descendants are implied. Consumers that care walk the subtree.
- The relay is a dumb broadcaster with a per-socket token bucket (50 frames/s, burst 100, silently
  dropped). It re-broadcasts wholesale to every other channel member. It does not replay to a
  member that joins later. That is why the buffer is per-consumer. That is why the Figma plugin
  accumulates instead of pushing per event. That is why a late-joining server takes its baseline
  anchor from the channel registry rather than from a frame.
- There is no unicast, and no membership signal. A frame addressed to a channel reaches every
  member of it, and a `join` is announced to nobody. The Figma plugin is never told that a consumer
  arrived or left, and it cannot enumerate them. So the Figma plugin cannot tailor a frame to one
  consumer. It cannot know whether a second one exists.
- The relay broadcasts command frames too. A server's command to the Figma plugin reaches every
  other member of the channel, `meta.sessionId` included. So session ids already traverse the
  channel between peers. Carrying them in a push's `writers[]` discloses nothing the transport does
  not already carry. It is also why a peer cannot derive attribution from what it overhears. Params
  name chosen ids, never created ones or a reflow closure.
- A single command switch serves every session. Dispatches from different sessions interleave
  through it and suspend at every `await`. So *which session is currently dispatching* is not a
  well-defined ambient value. A writer must be carried by the dispatch, not read from a global.
- The relay validates and re-broadcasts the parsed frame, so the meta schema is an allow-list. The
  relay drops an undeclared `meta` field in transit without error.
- The sandbox and the UI iframe are separate realms. The sandbox owns the events. The UI owns the
  socket, the channel and the register. So the UI iframe stamps the connection nonce and the
  addressable identity where it builds the frame.

### Limitations (honesty — principle 10)

Serves intents 2 and 5.

- **Best-effort, not exhaustive.** The relay silently drops frames over its rate limit. A `seq` gap
  converts a drop into a detected `gap`, but only once a later frame arrives on the same connection.
  A drop of the last frame of a burst, with no successor, stays invisible until the next connection
  event. The count silently under-reports until then. A large manual editing session should be
  treated with suspicion. The real guard is that acting on a removed node fails loudly.
- The accumulator can discard, and says so. At the last stage of its cap it evicts the oldest
  distinct id and reports `overflow`, which breaks the baseline. It never discards silently.
- A writer past `WRITERS_CAP` is mislabelled, not only over-reported. A frame names at most
  `WRITERS_CAP` writers. A session beyond that wins no bit, so its records leave unattributed. Every
  consumer keeps them, which is the safe direction. But an unattributed record carries the empty
  writer key, which is the user's. So that session's work merges into an adjacent user run instead
  of opening its own. A run boundary is lost for that flush, and `src` reads as the user rather than
  as an agent. It takes that many sessions writing inside one flush window to reach. Minting the
  table per frame keeps it a per-flush accident rather than a state.
- A session's own build can break its own baseline. Every write crosses the wire. So the agent's
  building spends `ACCUM_CAP` as well as the user's editing, and build size has no bound. Run
  merging absorbs the run-heavy shape without arming anything. But a build that touches enough
  distinct ids inside one flush window exhausts that stage too, and it reports `overflow`. The
  resulting `gap` obliges a re-read from every consumer. That includes the builder, over the file it
  has just written. This is the one operation the design makes able to break the baseline of the
  session that caused it. The escalation raises the threshold rather than removing it.
- Attribution has two silent-loss residuals. Both last for as long as the causing command is
  retained, and both are scoped to the sessions that caused them. The first is an edit on the very
  node a session is writing. The second is a move or resize of a node inside its reflow closure.
  That node is an ancestor in a hug chain, one of that ancestor's children, or a descendant of a
  node the session touched. Both are dropped for a session holding the corresponding bit. A session
  whose masks are clear of the node still receives them. But *"every other session"* would overstate
  it. Reflow closures overlap. So where two sessions are working in one auto-layout parent both hold
  every child of it in `rf`. A user's geometry edit on a shared child is dropped for both.
  Source-side attribution cannot eliminate either without before/after values it does not have.
  Everywhere else it fails toward over-reporting rather than silence.
- A cascade with several writers cannot always be attributed. Masks are per record, not per
  property. Where two sessions' reflow closures overlap, each of them explains away a user's move of
  a node inside both, independently. The shared auto-layout parent above is such an overlap.
  Coalescing aggravates it. One `documentchange` batch can carry two sessions' reflows and the
  user's edit on one node as a single record. So the loss needs no coincidence of timing to occur,
  only overlapping closures. The loss is visible to a third session, or on the user's next distinct
  edit. Resolving it would need per-property causation. That needs a table from every tool's
  expression-object params to `NodeChangeProperty` names. It is the same mapping the design refuses
  for the whole-record drop. Such a table is enormous and drift-prone. Principle 11's grammar defeats it the
  same way. So the honest statement is this. With N writers a cascade is attributable to the set of
  sessions whose closures contain the node, and no further. The design does keep the deliberate
  write. The server keeps a record that another session's `by` names whole (see Subtraction at
  ingest). So only an unclaimed geometry change can be lost this way.
- Retention reaches past the command it belongs to. An edit to a node a session touched is
  attributed to that session and dropped for it. That holds within that session's own last
  `RETAINED_COMMANDS` dispatches. Once the session stops dispatching, it holds until that session
  has been idle for `RETENTION_CEILING_MS`. One reach lets a deferred event find its own command.
  The same reach claims a user's edit to a node the agent recently worked on. The two are one
  mechanism and cannot be separated at source. A peer's activity does not shorten that reach,
  because the ring is that writer's own. Only `RETAINED_WRITERS` couples the sessions. It releases
  the longest-idle writer's whole set at once. That returns the writer's own deferred work to it as
  foreign. The sharpest case is undo. Undo restores the original id. So a user's undo of a node the
  agent just created fires a `delete` on a claimed id. The server drops it. The consequence there is
  not an under-count but a **stale reference**. The agent continues to believe a node exists that no
  longer does. That is the failure the loud `NODE_NOT_FOUND` remains the guard for.
- The retention ceiling is a wall-clock bound, and delivery has no proven one. The attributor admits
  a batch deferred past the idle release as a user edit. That is the agent's own work reported back
  to it. The ceiling is sized above the deferral the runtime is known to permit. But it cannot be
  raised freely, because the same constant sets how long a user's post-hand-over edits stay
  invisible. This is the one place the design still rests on delivery being eventually prompt.
- The `select` slot can carry the agent's own selection, and is suppressed more with company. A
  `select` record has no id to attribute on, so it is suppressed only while some dispatch is in
  flight. A selection change a session itself caused, delivered after its command exits, is recorded
  as somebody else's. With more sessions on the file the in-flight window is open more of the time,
  so more genuine selection changes are dropped as well. The slot is latest-wins context and never
  counts toward `pending_edits`, so the count cannot inflate. But `select` may describe where an
  agent last worked rather than where the user is, and it may go unreported on a busy file.
- Offline edits are invisible. The change feed reports every detected disconnect. But it reports
  edits made while the Figma plugin was closed only as a broken baseline. It never reconstructs
  them.
- An unsaved file's identity does not survive a Figma plugin reload. Its buffer and count file are
  orphaned, and its history restarts as a new file.
- Two concurrent unattributed sessions share one count file, and one writer. With no `sessionId` to
  key on, both write the sentinel last-writer-wins. Either may migrate it away on adoption. So the
  count either side reads can be mis-scaled or briefly absent (see Fallback). They also share the
  reserved writer name. Because of that, each subtracts the other's records as its own, and neither
  sees the other's work. This is the one configuration in which a second agent stays invisible. It
  is reached only when the identity hook is absent for both. Never a data hazard. The value selects
  a path and a mask, and grants no access.
- A co-agent's build arrives as a flood, honestly counted. A session that creates several hundred
  nodes leaves several hundred pending things in every other session's buffer. The count is true and
  the drain stays bounded. So the drain returns the records `limit` at a time, with `remaining`
  naming the frames that hold them. The sensible response to a large foreign count is to re-read the
  affected region rather than consume the list. That judgement is tool usage, not something the
  change feed decides. `remaining` makes the region nameable. It does not make the choice.
- `mine` is evidence in one direction. A property listed there is proof that this session's write
  reached the document, because the runtime fired a change for it. A folded record pairing it with
  `props` is proof that a foreign run followed. The projection reports a property only when its last
  writer is foreign, so the pairing cannot arise the other way round. A property not listed is not
  proof of the opposite. The shadow may have been released under `BUFFER_CAP`'s first stage, lost
  with the buffer on a reconnect, or never recorded. That last case happens because the write
  predates the buffer. So `mine` upgrades *unknown* to *superseded* and never upgrades anything to
  *never landed*. That is the useful direction, because a write believed lost is re-issued and a
  write wrongly believed to have landed is not.
- Subtraction costs the subtractor a little memory. The drain never reports a session's own writes,
  but they are not free either. Each one leaves a self run of short strings on the id it touched.
  That is the price of being able to say *superseded* rather than *unknown*. `BUFFER_CAP` bounds it.
  Its first stage releases shadows before anything else, and it does so silently. So under pressure
  the answer degrades to the one the design would have given without it.
- Values are the node's state at capture, not at the event. Batched delivery means the value read
  when a change arrives can already include a later change. The change feed will also report that
  later change. Within a run the final value still converges, because the run's value is
  last-writer-wins over the same property. The intermediate reading inside a fast alternation is
  unavailable. A drain therefore describes where the document arrived, never every step it took.
- A value withheld is indistinguishable from one that could not be read. Four causes put a property
  in `props` and not in `set`. The value may have been too large, over the record's budget, past the
  response's budget, or on a node whose access threw. All four say the same thing to the reader:
  *re-read this*. Distinguishing them would spend a field per property to change nothing the agent
  does.
- The run cap loses order, silently. Beyond `RUNS_PER_ID_CAP` an id's two oldest adjacent foreign
  runs merge, and the folded view cannot report it. The runs view marks the survivor `merged`,
  whichever layer merged the runs, because the flag rides the wire. No change and no value is lost,
  so the baseline stays intact. But a reader asking *who set this first* about a heavily contested
  node can be told only *one of these writers*. That is deliberate. The alternative is either an
  unbounded history per id or the loss of a change. The design will spend order before it spends
  either.
- The folded `src` is conjunctive, so it can under-label another agent's work. A record whose runs
  include both a foreign agent and the user carries no `src`, reading as *the user may have done
  this*. That is the direction that obliges more care, and it costs a foreign agent's write its label
  whenever a user edit shares the entry. `detail: 'runs'` recovers it. The folded view will not
  guess.
- A delete locates itself only if something earlier did. A `RemovedNode` has no parent, so a
  delete carries no `pg` / `fr` of its own. Where the buffer already holds an entry for that id, the
  delete inherits the locator and buckets normally. An earlier run on the same node established that
  locator, and the collapse keeps the latest defined value. Where the node's first appearance in the
  buffer is its deletion, it falls into `remaining.other`. So the map of where to look is weakest
  about the change class that matters most. A drain dominated by deletions of nodes the reader never
  saw change degrades toward a bare count. Recovering that case would need the neighbourhood
  captured before every delete, for every node, against no command that named it.
- Attribution is checkable without a human. Event shape is not. A second session's writes are
  foreign by construction. So the attribution rules can be exercised end to end without anyone at
  the keyboard. That does not reproduce how a person's edits reach the runtime. An arrow key inside
  an auto-layout frame reorders a child and carries `parent` alongside the positional properties. No
  command dispatch causes that shape. Confidence in the masks is therefore transferable. Confidence
  in the handling of human event shapes is not.

## Acceptance criteria

Run each command from the repository root. Each command passes when it exits 0.

- [ ] `(cd packages/server && bun test test/change-feed/feed.test.ts -t 'ChangeFeed baseline lifecycle|ChangeFeed gap arms')` (intent 3).
- [ ] `(cd packages/server && bun test test/change-feed/ingest.test.ts -t 'attachChangeFeed disconnect arms')` (intent 3).
- [ ] `(cd packages/server && bun test test/change-feed/feed.test.ts -t 'BUFFER_CAP degrades in three stages')` (intent 3).
- [ ] `(cd packages/server && bun test test/change-feed/subtract.test.ts test/change-feed/feed.test.ts -t 'resolveIngest|bitFor|ChangeFeed subtraction at ingest')` (intents 4 and 5).
- [ ] `(cd packages/figma-plugin && bun test src/feed/write-scope.test.ts -t 'createWriteScope retention|createWriteScope per-writer generations')` (intents 6, 7 and 8).
- [ ] `(cd packages/server && bun test test/change-feed/fold.test.ts -t 'foldEntry|renderRuns')` (intent 9).
- [ ] `(cd packages/shared && bun test test/value-cap.test.ts)` (intent 10).
- [ ] `(cd packages/figma-plugin && bun test src/feed/capture.test.ts -t captureValues)` (intent 10).
- [ ] `(cd packages/server && bun test test/change-feed/feed.test.ts test/change-feed/fold.test.ts -t 'ChangeFeed truncation receipt|ChangeFeed drain budgets|hotspots')` (intent 11).
- [ ] `(cd packages/figma-plugin && bun test src/feed/flusher.test.ts)` (intent 12).
- [ ] `(cd packages/server && bun test test/change-feed/count-mirror.test.ts test/change-feed/count-mirror-wiring.test.ts)` (intents 13 and 16).
- [ ] `(cd packages/server && bun test test/tools/pull-changes.test.ts)` (intent 14).
- [ ] `(cd packages/figma-plugin && bun test src/feed/self-write-attributor.test.ts -t admitContext)` (intent 17).
- [ ] `(cd packages/shared && bun test test/change-feed.test.ts)` (intents 4, 9 and 10).
