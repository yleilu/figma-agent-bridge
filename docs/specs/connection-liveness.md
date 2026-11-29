---
title: "Connection Liveness"
created: 2026-07-11T14:30:00+08:00
tags:
  - figma-bridge
  - specs
  - liveness
  - watchdog
  - heartbeat
  - bridge
type: spec
related:
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/specs/plugin-presence]]"
  - "[[figma-bridge/docs/specs/request-envelope]]"
  - "[[figma-bridge/docs/specs/version-handshake]]"
  - "[[figma-bridge/docs/principles]]"
---

# Connection Liveness

## Requirements

### Purpose
Connection Liveness is a **best-effort** detection layer (**principle 10**). It makes a dead-plugin failure
fast and clear rather than a 30-second hang. The authoritative guard does not change: a command to
a dead file fails loudly.

### Intent
1. A command to a file whose Figma plugin died silently while the agent acts on it must fail with
   `DISCONNECTED` in seconds, not after the full command timeout.
2. The watchdog must never shorten the timeout of a command, and a pong must keep a slow command
   of a live Figma plugin alive.
3. A command that replies within the grace window must never start the watchdog.
4. The pending command must settle exactly once: by its reply, by the watchdog refusal or by its
   own timeout.
5. After the watchdog declares a Figma plugin dead, each later command to that file must fail fast
   with `DISCONNECTED` until a new connection registers, the entry closes or the heartbeat reaps
   it. A reconnected Figma plugin must never receive that `DISCONNECTED`.
6. An idle Figma plugin that dies silently must leave the availability registry within about two
   heartbeat ticks. The heartbeat interval is 10 seconds.

## Design

This spec obeys [[figma-bridge/docs/principles|the principles]]. This is **bridge** mechanism. **Principle 1**
requires a reliable pipe that fails fast and honestly. **Principle 3** states that a command must fail loudly
when it addresses a file with no live Figma plugin. It must never hang.
[[figma-bridge/docs/specs/overview|overview.md]] owns the availability registry and its heartbeat.
[[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]] owns the presence block and the
`leave` frame. This spec owns the **command-liveness watchdog**, the **app-level `ping`/`pong`** and
the **server-side dead-channel marker**. It also sets the heartbeat interval.

### Overview

Serves intents 1 and 6.

A Figma plugin can die silently. A closed tab, a quit app, a crash and a dropped network all kill it
this way. The dead Figma plugin sends no `leave` frame and no clean socket close. The result is a
"half-open" connection. Two bad things then happen until something detects the death:

- A command to that file hangs for the full ~30s command timeout. It hangs because the server
  can't tell a dead Figma plugin from a slow-but-alive one. The server therefore waits until the
  timeout ends.
- The file keeps showing as online in the availability registry until the heartbeat reaps it. The
  presence block also keeps showing it.

The core problem is that the server conflates two questions. The first question asks whether the
Figma plugin is alive, and the answer should be cheap and fast. The second question asks whether this
command finished, and that command is possibly slow. A big scan and an export are legitimately slow.
Connection Liveness separates the two questions across three complementary layers:

| Layer | Detects | Latency | Owner |
|---|---|---|---|
| **`leave` frame** | a **graceful** close (user closes the plugin) | instant | [[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]] |
| **Command-liveness watchdog** | a plugin that **died while the agent is acting on it** | ~seconds | this spec |
| **Heartbeat** | an **idle** plugin that died (tab/quit/crash) and isn't being acted on | ~one interval | [[figma-bridge/docs/specs/overview|overview.md]] (interval set here) |

Connection Liveness is best-effort (**principle 10**). The watchdog shrinks the hang on a dead file from ~30s
to a few seconds. The shorter heartbeat shrinks the registry-staleness window. The ultimate guard
does not change: a command to a dead file fails loudly with `DISCONNECTED`. The job of this feature
is to make that failure fast.

### Scope

Serves intents 1, 5 and 6.

**Covers:** the command-liveness watchdog (server), the app-level `ping`/`pong` command, the
server-side **dead-channel marker** and the heartbeat interval value. The Figma plugin's UI iframe
answers the `ping`/`pong` command. The marker fast-fails a later command.

**Does not cover:**
- **The heartbeat mechanism itself** (the ws-transport ping/pong, the `alive` reaper).
  [[figma-bridge/docs/specs/overview|overview.md]] owns it. This spec only sets its interval.
- **The `leave` frame and the presence block.**
  [[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]] owns them. This spec makes the
  `DISCONNECTED` they rely on prompt.
- **The `{error, code}` envelope and addressing.** [[figma-bridge/docs/specs/overview|overview.md]]
  and [[figma-bridge/docs/specs/request-envelope|request-envelope.md]] own them. The watchdog refuses
  the command with the existing `DISCONNECTED` code.

### The command-liveness watchdog

Serves intents 1, 2, 3 and 4.

Every command the agent runs carries its full timeout. That timeout is the standard command timeout,
which is long enough for a slow scan or a slow export. The watchdog runs concurrently, and
only when the server needs it:

- A fast command never starts it. A command that replies within a short **grace window** completes
  normally, and the watchdog never starts. There is zero overhead on the common path.
- On a slow command, probe liveness, not the command. If the grace window ends with no reply, the
  server sends a lightweight `ping` on the same channel. The `ping` carries a short timeout. The
  server sends it concurrently with the real command, which is still pending.
  - **Pong received** → the Figma plugin is alive, and the command is only slow. The server keeps
    waiting and keeps probing. The real command's own timeout does not change.
  - **Consecutive missed pongs** (a small threshold, to ignore a transient blip) → the Figma plugin is
    dead. The watchdog refuses the pending real command at once with `DISCONNECTED`. It does not wait
    for that command's timeout. The server also sets the **dead-channel marker** (below).

The grace window, the ping interval and the missed-pong threshold are **tuning details**, not
contract. Each one trades false-kill risk against detection latency. The **invariants** are these: (1)
The server never shortens the real command's timeout. (2) A pong keeps a slow-but-alive command alive.
(3) A dead Figma plugin fails in seconds, not in the full command timeout.

**Settle-once and teardown (invariant).** The pending real command settles exactly once. The
watchdog's `DISCONNECTED` refusal and the real reply race the same pending entry. Whichever one
arrives first wins. A late reply for an already-settled request is a no-op. The real command settles
by a reply, by a refusal, or by its own timeout. The watchdog loop and every outstanding
liveness-`ping` pending entry are then removed.

**Why this beats the alternatives:** a shorter command timeout would break a legitimately-slow
command. A mandatory pre-flight ping would tax every command. The server probes only when a command
is already slow, which is exactly when "slow vs. dead" is ambiguous. The cost is therefore paid only
when it buys information.

### The app-level `ping` / `pong`

Serves intent 2.

The watchdog needs a probe that a dead Figma plugin fails but a busy-but-alive Figma plugin answers.
This need forces one load-bearing design choice.

#### The main-thread vs. UI-iframe split (load-bearing)

Serves intent 2.

The Figma plugin is two separate JS contexts. The Figma plugin's **sandbox** runs `figma.*` and the
actual commands. The Figma plugin's **UI iframe** holds the WebSocket. A command is "slow" precisely
when the sandbox is busy, such as during a large synchronous scan. Therefore:

- **The UI iframe MUST answer the `ping`. The UI iframe MUST NOT forward the `ping` to the
  sandbox.** The UI iframe's event loop stays free while the sandbox is blocked, so a busy-but-alive
  Figma plugin still pongs. A `ping` routed to the sandbox, like every normal command, would time
  out during a slow command. It would then false-kill a live command mid-scan. That is the exact trap
  this rule avoids.

#### The command

Serves intents 1 and 2.

- `ping` is a **bridge-internal command**, not an agent-facing tool. It is the same class as the
  `close_plugin` lifecycle command. It is a `command: 'ping'` inside a normal message frame. It is not
  a transport-level frame type. It is also distinct from the removed legacy `Ping` and `Pong` frames
  ([[figma-bridge/docs/specs/version-handshake|version-handshake.md]]). The command set gains `ping`,
  which is a wire-surface change carried under the principle 2 handshake (a minor bump). A pre-`ping`
  Figma plugin is flagged `INCOMPATIBLE` at connect. The watchdog therefore never reaches that
  Figma plugin. It never false-kills the Figma plugin for not answering a command it doesn't know.
- The server sends `ping` through the normal request path, with its own `requestId` and a short
  timeout. Its pong therefore resolves through the standard reply-correlation path. The server needs
  no special channel of its own.
- The Figma plugin's UI iframe intercepts `ping` on receipt and replies directly with a minimal
  pong. The pong is the normal reply frame (`{ meta: { requestId }, result }`), and it echoes the
  ping's `requestId`. The UI iframe replies before it would otherwise forward the command to the
  sandbox. The relay forwards the `ping` like any other command. The relay interprets nothing
  (**principle 1**). Only the Figma plugin's UI iframe treats the `ping` in a special way.

### The dead-channel marker

Serves intent 5.

After the watchdog detects a death, a later command must also fast-fail. The fast-fail needs no new
probe, and no wait for the relay's heartbeat to reap the entry from `/channels`. The file gate
re-reads `/channels` on each call, and there is no availability cache. The marker is therefore beside
the file gate.

- On a watchdog death, the server records the dead instance's identity as **declared-dead**. That
  identity is the `/channels` entry's `epoch`. `epoch` is the connection nonce that the Figma plugin
  mints on each `register` or reconnect
  ([[figma-bridge/docs/specs/request-envelope|request-envelope.md]]). The registry republishes `epoch`
  on the entry at every register ([[figma-bridge/docs/specs/overview|overview.md]]). The server also
  removes the file from its joined set. The **file gate** then returns `DISCONNECTED` for that file.
  The Figma plugin was live and then died. The gate does not return `WRONG_FILE`, which is for a
  `fileKey` that was never available. The gate returns `DISCONNECTED` only while the current
  `/channels` entry's `epoch` still matches the declared-dead value. There is no auto-join and no
  re-probe. Both `epoch` and `connectedAt` are `ChannelInfo` fields on the entry the gate reads. The
  marker keys on `epoch`, because a register is exactly what refreshes `epoch`.
- The marker keys on the instance's connection, not on the channel. This choice is load-bearing. A
  saved file's channel id is deterministic (`file-<fileKey>`). A reconnect therefore reuses the same
  channel and overwrites the `/channels` entry in place. The entry never disappears. A channel-string
  marker would therefore stick. It would wrongly return `DISCONNECTED` for the healthy reopened
  Figma plugin.
- **What clears it.** Three paths clear the marker. Each one is a change in the published connection
  identity.
  - **Reconnect.** The returning Figma plugin re-registers and publishes a fresh `epoch`. The entry
    then no longer matches the declared-dead value, so the marker self-clears the instant a fresher
    instance registers. This is true whether that register creates the entry, or rebinds an entry
    that the server still kept open.
  - **Clean close.** The registry entry is bound to the socket of the Figma plugin that registered
    ([[figma-bridge/docs/specs/overview|overview.md]]). A `leave` frame or a socket `close` therefore
    removes the entry outright. Nothing is left to match.
  - **Heartbeat reap.** For an idle death with no reconnect, the heartbeat reaps the entry. The marker
    then becomes moot.

  A declared-dead `epoch` that matches no current entry is inert, not a false positive. With no entry
  the file is not available at all, and the gate answers on that basis.
- The server does not tell the relay to reap. The relay's heartbeat owns its own registry. That
  is clean layering (**principle 1**). The marker is only the server's fast-fail bridge. It bridges watchdog
  detection, which is instant, and one of two later events. Those events are a reconnect,
  which clears the marker, and a heartbeat reap, which takes about one interval.

This design also corrects the **presence block**. Once the heartbeat reaps the file from `/channels`,
the block stops listing the file and reports it in `recently_offline`
([[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]]). The shorter heartbeat makes that
correction prompt for an idle file. The marker makes it prompt for a file the agent just touched.

### Heartbeat interval

Serves intent 6.

[[figma-bridge/docs/specs/overview|overview.md]] owns the availability-registry heartbeat. That
heartbeat is a **ws-transport** ping/pong, and the socket layer answers it. It therefore detects a
silently-dead idle Figma plugin that the watchdog never probes, because no command was in flight.
This spec sets its interval to 10 seconds. Worst-case idle detection is about two missed ticks, or
about 20s. The cost is one tiny transport ping per
connection every 10s, which is negligible. This interval is the one lever that covers an idle death
uniformly, because it needs nothing from the peer.

### How the three layers coordinate

Serves intents 1, 5 and 6.

```mermaid
flowchart TB
    Close["plugin goes away"] --> G{how?}
    G -->|graceful close| LV["leave frame → relay removes now\n(plugin-presence.md)"]
    G -->|agent is acting on it| WD["watchdog: ping fails →\nreject command DISCONNECTED\n+ mark channel dead"]
    G -->|idle, no command in flight| HB["heartbeat (10s): missed pong →\nrelay reaps from /channels"]
    WD --> MK["dead-channel marker →\nsubsequent commands fast-fail\nuntil reconnect or heartbeat reap"]
    HB --> REG["/channels + presence block correct"]
    MK --> REG
    LV --> REG
```

- **Graceful close** → `leave` frame → instant.
- **A command on a dead file** → watchdog → `DISCONNECTED` in seconds. The marker keeps the failure
  fast until the heartbeat reaps the entry.
- **Idle death** → heartbeat (10s) → reap within about one to two intervals.

The layers are complementary, not redundant. The `leave` frame is prompt, but it fires only on a
graceful close. The watchdog is prompt, but it covers only a file with a command in flight. The
heartbeat covers everything else, but it is the slowest layer. Together they make "the Figma plugin is
gone" reach the agent fast on every path.

### Design constraints

Serves intents 1, 2 and 6.

These Figma facts and architecture facts shape this design:

- The Figma plugin is two JS contexts. The Figma plugin's sandbox runs `figma.*` and the command
  handlers. The Figma plugin's UI iframe holds the WebSocket. A slow command blocks the sandbox, and
  the UI iframe stays responsive. This is why the UI iframe must answer the `ping`, and the sandbox
  must not.
- The relay is a dumb transport (principle 1). It forwards `message` frames to channel members without
  interpreting the command. The app-level `ping` therefore rides through like any command. Only the
  Figma plugin's UI iframe and the server give it meaning.
- The transport heartbeat is a separate mechanism. The socket layer answers the relay's ws-level
  `ping()`/`pong`, independent of the Figma plugin's JS. That mechanism detects an idle death. The
  app-level `ping` in this spec is a different thing. It proves the Figma plugin's UI iframe is
  alive, and the server correlates it by `requestId`.
- Each command carries its own timeout. The default is 30s. A slow operation such as `export` or a
  large `create_tree` overrides the default to a larger value
  ([[figma-bridge/docs/specs/overview|overview.md]]). The watchdog keeps whatever timeout the command
  carries, and never shortens it. The watchdog adds no per-command tuning of its own.
- **A silently-dead peer sends nothing:** no `leave`, no clean close. The only way to detect it is a
  probe that times out. That probe is the watchdog's `ping` or the heartbeat. The probe cadence
  therefore bounds detection latency from below. The latency cannot be zero.

### Limitations (honesty — principle 10)

Serves intents 1 and 2.

- The watchdog covers only an in-flight command. The heartbeat catches a Figma plugin that dies
  while the agent is not acting on it. The heartbeat needs about 10 to 20 seconds. The watchdog does
  not catch such a death. That is the intended division of labour.
- **An irreducible first-fire window.** The very first command after a silent death still waits for the
  grace window and one probe cycle. It fails only after that wait, which is a few seconds, not
  instant. There is no way to fail before a probe of a peer that looks connected.
- **Best-effort, not a guarantee.** The watchdog reduces the hang. It does not replace the loud
  `DISCONNECTED` that is the real guard. Consider a pathological Figma plugin that answers pings and
  never answers the real command. It would still ride its full command timeout. That is correct,
  because by the ping it is alive.

## Acceptance criteria

Run each command from the repository root. Each command passes when it exits 0.

- [ ] `(cd packages/server && bun test test/figma-client.test.ts -t 'command-liveness watchdog')` (intents 1, 2, 3 and 4).
- [ ] `(cd packages/server && bun test test/figma-client.test.ts -t 'mock plugin: ping')` (intent 2).
- [ ] `(cd packages/server && bun test test/figma-client.test.ts -t 'isInstanceDead')` (intent 5).
- [ ] `(cd packages/server && bun test test/tools/shared.test.ts -t 'declared this instance dead')` (intent 5).
- [ ] `(cd packages/relay && bun test test/relay.test.ts -t 'relay heartbeat default|evicts a client that misses a heartbeat')` (intent 6).
