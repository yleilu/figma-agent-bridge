---
title: "Figma Runtime Gotchas — File Identity & Plugin Activation"
created: 2026-07-08T20:40:00+08:00
tags:
  - doc
  - figma-bridge
  - figma-runtime
  - file-identity
  - activation
type: doc
related:
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/principles]]"
---

# Figma Runtime Gotchas — File Identity & Plugin Activation

> Why this doc exists. Live-verified runtime facts (2026-07-08) gathered while
> designing **per-file channels** (one-file-one-channel). These are hard Figma-runtime
> constraints on how we identify a file and detect which file is "active". A throwaway
> `__probe` command established them. We drove that command over the relay against a real
> running Figma plugin. We did not read them from docs alone. We must check
> the Figma plugin's runtime behaviour live. A headless mock can't catch it. This doc is
> that verification.

## TL;DR — the design-binding facts

| Question | Answer |
|---|---|
| Stable per-file id? | **`figma.fileKey`** — but only with `"enablePrivatePluginApi": true` in the manifest (see §2). |
| `figma.root.id`? | **`"0:0"`** — the same for every file. Useless as identity. |
| `figma.root.name` (file name)? | Available & reliable. The relay's `ChannelInfo.fileName: null` is a **timing bug**, not an availability problem. |
| Passive "window active/inactive" hook? | **No.** UI `focus`/`blur`/`visibilitychange` do **not** fire on a Figma focus change. |
| Any "which file is frontmost" signal? | **None exists.** Only per-file interaction events (`selectionchange` etc.). |

## 1. File identity

We ran the probe on "iOS and iPadOS 27 (Community)" (a Community file the user was viewing).

| Candidate | Result | Verdict |
|---|---|---|
| `figma.fileKey` (no flag) | `undefined`; `'fileKey' in figma === false` | Absent for a normal plugin. |
| `figma.fileKey` (with `enablePrivatePluginApi`) | `"qCZ3T6oQxO87myTIx9seZ1"` (a real, stable key) | ✅ **Usable identity** — see §2 for the cost. |
| `figma.root.id` | `"0:0"` | ❌ Non-unique across files. Dead. |
| `figma.root.name` | `"iOS and iPadOS 27 (Community)"` (via `get_document_info`) | ⚠️ Available, but **mutable & non-unique**. Good display name / fallback, not a hard id. |
| `figma.currentUser` | **Threw:** `"currentuser" permission not specified in manifest.json` | Gated; confirms Figma's permission model gives actionable errors. Not a file id. |

We checked the `fileName: null` bug. Its cause is timing, not availability.
`get_document_info` returns the real name every time. The relay registry shows `null`
because the Figma plugin's UI iframe sends the `register` frame first. The Figma plugin's
UI iframe sends it before it processes the `file-name` message from the Figma plugin's
sandbox. `useRelay.ts` reads `fileNameRef.current`, which is still `null`. This bug is
fixable independently.

## 2. `enablePrivatePluginApi` — the cost of `fileKey`

Figma docs (verbatim): *"The file key of the current file this plugin is running on. **Only private plugins and Figma-owned resources** (such as the Jira and Asana widgets) have access to this. To enable this behavior, you need to specify `enablePrivatePluginApi` in your `manifest.json`."*

We checked this empirically:

- We added `"enablePrivatePluginApi": true` to `manifest.json` and relaunched the Figma
  plugin. `figma.fileKey` then returned a real key on a dev-loaded Figma plugin. So a
  dev-loaded Agent Bridge does count as eligible.
- We observed no blocking consent dialog on the relaunch. The headless relaunch completed,
  and the Figma plugin auto-reconnected.

**Deployment caveat.** Whether `fileKey` works depends on how the user installs
the Figma plugin:

| Deployment | `fileKey` with flag? |
|---|---|
| Dev-loaded (import manifest — today's install flow) | ✅ Verified working |
| Private organization plugin (Enterprise) | ✅ Per docs |
| **Published to the public Figma Community** | ❌ Flag is for private plugins. Expect `fileKey` unavailable |

Agent Bridge's current distribution is dev-loaded. Each user imports the manifest via the
Claude Code plugin. So `fileKey` is viable, provided we ship the flag. The design must
still keep a **fallback identity** (fileName) for any context where `fileKey` is
`undefined`.

## 3. Activation — "which file is the user looking at?"

- The Figma plugin's UI iframe `focus`/`blur`/`visibilitychange` DO NOT FIRE. Across
  two full Finder↔Figma app-focus toggles, the activity log captured only the initial
  `mount` event. It captured zero focus/blur/visibility events. `document.hasFocus()` is
  `false` even while Figma is foreground. The canvas holds focus, not the Figma plugin's
  UI iframe. ➜ The "window active/inactive hook" idea is not viable.
- The Figma plugin's sandbox core events (`figma.on`) DO fire. A scripted,
  self-restoring page toggle produced two `currentpagechange` events. `selectionchange` /
  `documentchange` are the same class of core event and fire the same way.
- But there is no frontmost-window signal. These events say *"the user interacted with **this** file"*. They do not say *"this file is the frontmost window"*. No Figma API reports which open file/window is focused. So the agent can only infer the "active file" (most-recently-interacted) or set it explicitly.

## 4. Implications for the per-file-channel design

1. **Identity:** adopt `figma.fileKey` as the per-file key, gated behind
   `enablePrivatePluginApi`. Use fileName as the documented fallback for contexts where
   `fileKey` is `undefined`.
2. **Availability, not activation.** The design uses the relay **availability registry**
   (`{fileKey → {channel, fileName, connectedAt}}`). Register, close and heartbeat
   maintain it. The design also uses explicit `fileKey` targeting with a hard no-guess
   failure. An unavailable target fails and asks (principle 3). There is no default, not even the
   only open file. The design drops the passive focus hook. The design considered the
   "last-interacted"/most-recently-active heuristic and did NOT adopt it. It chose
   availability over activity. A most-recently-active default is exactly the guess principle 3
   forbids. Do not promise automatic frontmost detection (principle 10).
3. We must fix the **`fileName` timing bug** regardless. It is the fallback identity and
   the human-facing label in the registry.

## 5. Untested edges (follow-ups before the spec hardens)

- **Never-saved "Untitled" file (no URL yet):** `fileKey` is likely `undefined` even with
  the flag. This is untested. Only a saved Community file was open. Check this with an
  unsaved file.
- **Two concurrent files / two windows:** an earlier live probe proves the cross-file
  broadcast collision. Two files were open in separate Figma windows, and each ran the
  plugin. Both plugins joined one shared channel, and one broadcast reached both files. We
  did not re-test per-file activation across two windows here.
- **First-run consent for `enablePrivatePluginApi`:** we observed none on the relaunch.
  Check the behaviour on a truly first install.
- **`requestAnimationFrame` / `setTimeout` throttling** as an "is-this-iframe-backgrounded"
  proxy. Browsers throttle background-tab timers. This proxy is untested in Figma's
  webview. It is likely moot since `visibilitychange` already doesn't fire. The web
  research still marked it the most promising untested heuristic.

## 6. Web-research verdict — reliable active-file detection is IMPOSSIBLE

A 6-angle deep-research pass settles the activation question. The pass used 16 primary and
forum sources. It checked 25 claims adversarially, and 22 of them held. The answer is
high-confidence and unanimous across primary sources:

- No API, property, or `figma.on(...)` event reveals which of several open
  files/windows is frontmost. The entire `figma` surface and every event are
  single-document-scoped. We checked this against the Figma Plugin API changelog dated
  2026-06-23.
- The only 2024–2026 "focus" additions are node-level: `figma.currentPage.focusedNode`
  (Dev Mode / Slides / Buzz) reports a focused node within one page. It structurally
  cannot indicate which window is frontmost.
- Presence signals are per-file: `activeUsers` / `currentUser` / `ActiveUser` expose no
  `isActive`/`frontmost` flag. A grep of the master typings returns zero hits.
- **Official stance:** *"Users can only run one plugin and one action at a time"* and *"it's not possible to build plugins that run in the background"*. This is in tension with the same earlier live probe: two files in separate windows each ran the plugin at the same time. So two concurrent Figma plugins are possible. The two facts reconcile: each window runs its own instance. The phrase "one at a time" is per-invocation. Figma does not document background instances as suspended. Community evidence reports that they still run. But this is unofficial. So do not rely on a "heartbeat = active" proxy.
- The least-bad in-API heuristic is weak: `ActiveUser.position` (cursor) is non-null
  only while the mouse is on that file's canvas. It is `null` over panels or over the
  Figma plugin's UI iframe. It is also document-scoped, and we can't compare it across
  files. It is not reliable.
- What this leaves for the design: no signal identifies the frontmost file. So the
  design relies on the relay availability set. That set holds the files that have a live
  Figma plugin. The design also relies on explicit `fileKey` targeting. We weighed a
  server-side last-interacted heuristic as a possible default and rejected it. That
  heuristic heartbeats a `selectionchange`/`documentchange` timestamp and reads "active"
  as most-recently-active. Principle 3 forbids any guessed default. So an unavailable or ambiguous
  target fails and asks rather than auto-selecting. (Recorded here as a
  considered-and-rejected option, not part of the shipped design.)

**Sources:** developers.figma.com `/docs/plugins/api/figma`, `/ActiveUser`, `/User`,
`/properties/figma-on`, `/updates` (changelog).
`forum.figma.com` `"how to determine if the plugin window is active"`.
`github.com/figma/plugin-samples#24` (Figma staff: "plugins can only run one at a time").

**Design implication:** activation cannot be auto-detected, so the design does not try.
Use the relay availability set with explicit `fileKey` targeting. An unavailable or
ambiguous target fails and asks (principle 3). There is no soft default, and no most-recently-active
fallback. Do not promise passive or frontmost detection (principle 10).

## Evidence & method

- **Probe:** a temporary `__probe` command added to `packages/figma-plugin/src/code.ts`
  (returning `fileKey`/`root.id`/`root.name`/`currentUser` + a buffered activity log),
  plus temporary UI focus listeners and sandbox `figma.on` listeners. All reverted. The
  main repo is clean.
- **Driver:** throwaway `bun` scripts under `packages/server/` talking over the relay
  (`ws://localhost:18080`) to the live Figma plugin, per the `figma-plugin-automation`
  skill's `build:hot` hot-reload loop. All deleted.
- **Key raw results:** `fileKey` `undefined`→`"qCZ3T6oQxO87myTIx9seZ1"` (flag flip).
  `root.id` `"0:0"`. Activity log = `mount` only after focus toggles, then
  `currentpagechange ×2` after a scripted page toggle.
