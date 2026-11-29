---
name: figma-connection
description: >-
  Use when the Figma MCP raises an addressing or connection question — which file to
  target, driving multiple files at once, or a WRONG_FILE / DISCONNECTED / INCOMPATIBLE
  response — or when the version handshake says the plugin and server are incompatible, or
  tools time out / say disconnected. Carries the fileKey addressing doctrine and guides the
  fix: refresh the Figma plugin (re-run figma-setup), or update a stale server, and how to
  confirm it.
version: 0.2.0
---

# figma-connection skill

Diagnose a version mismatch or a lost connection between the Figma plugin and the
server. Then fix it.

---

## Addressing a file

Every file tool needs a `fileKey`. Run `connect` or `status` first. Read the target
file's `fileKey` from `status().joined[]` or from `connect().available[]`. Pass that
`fileKey` on every file-addressed call. The server never guesses which file (principle 3).

- **Multiple files:** one agent can drive several files at once. Address each file by
  its own `fileKey`.
- **`WRONG_FILE`**: the fileKey is unknown or unavailable. The server lists the
  available files and asks you to choose. ASK, never retry with a guessed fileKey.
- **`DISCONNECTED`**: that file has no Figma plugin. Open the Figma plugin for that
  file, or open it again.
- **`INCOMPATIBLE`**: a version skew between the Figma plugin and the server.
  Reconnecting does not help. Update the stale side. See below. Version order is not
  build recency: after a version renumber the lower number can be the newer build. So
  diagnose by which side was actually rebuilt, never by comparing the two numbers.

`connect` / `status` and the machine-global feedback and GitHub-auth tools are the
exceptions. They take no per-call `fileKey`.

---

## What a mismatch means

A version mismatch is a **breaking major.minor version skew**. The app-semver handshake
(principle 2, see `version-handshake.md`) compares the Figma plugin's reported version
to the server's version on connect. The handshake ignores patch differences. A minor or
major difference fires the error:

> _"Figma plugin version 'X' is incompatible with server version 'Y' (major.minor mismatch). Update whichever side was not rebuilt — version order is not build recency, so the lower number can be the newer build after a renumber."_

The two sides differ only when they were built from different releases. A same-build
Figma plugin and server always match.

---

## Usual cause: stale Figma plugin

The user imports the Figma plugin by hand (Plugins → Development → Import plugin from
manifest). Figma re-reads whatever files sit at the path it imported. Nothing refreshes
those files on its own. So the Figma side stays on the old build after the server side
moves forward. It stays there until someone updates it.

Fix: refresh the files at the path Figma already imported. Which files depends on how
the user installed:

- **Claude Code plugin (the usual case).** Refresh the marketplace first. Then update
  the Claude Code plugin. Then reload or restart Claude Code. Then run the
  `figma-setup` skill. `figma-setup` replaces the payload's contents at the path it
  reports. `figma-setup` Part 1 holds the copy mechanics. Run `figma-setup` before you
  update the Claude Code plugin and reload the host, and it just re-copies the old
  version.
- **From a clone.** Pull the clone. Rebuild the Figma plugin (`bun run build:plugin`).
  Then open it again. The import points into `packages/figma-plugin/`, and the build
  rewrites that directory in place.
- **Hand-imported release archive.** Download `figma-plugin.zip` from the GitHub
  release at the version the server reports. Unzip it over the same directory the user
  imported from.

Then close the Figma plugin. Then open it again. It re-reads its files on each run, and
it auto-connects on launch.

None of those cases needs a re-import. The path Figma stored does not change. A
re-import is for a broken import only. The manifest or its sibling `dist/` was moved or
removed, so the stored path resolves to nothing.

Repair that by importing the Figma plugin again from the new location: Plugins → Development → Import plugin from manifest…

Select the `manifest.json` that `figma-setup` reported, or the one in the clone or the
unzipped archive. Never repair it by reinstalling the server side.

---

## Less common: stale server

If the server is the stale side, the server side has to move forward. A stale server
was not rebuilt or reinstalled when the Figma plugin was. Decide by which side you last
rebuilt, never by which number is lower. The error no longer names a stale side,
because the two numbers cannot tell you one. There is no binary to refresh. The server
is a JavaScript bundle that runs with `bun`. Whatever installed the server holds the
bundle:

- **Claude Code plugin:** the server bundle and the Claude Code plugin's metadata are
  the same package. So a stale server means a stale Claude Code plugin. Refresh the
  marketplace. Update the Claude Code plugin. Then reload or restart Claude Code
  (`/mcp restart` or a new session). Finish by running `figma-setup` again, so both
  sides land on the same version.
- **Standalone MCP entry** (`bunx figma-agent-bridge@<version>`): the entry pins an
  exact version. Bump it to the version the Figma plugin reports. Then restart the MCP
  client.
- **Local dev:** the server runs from the clone's source, so there is nothing to
  rebuild. Pull the clone. Then restart the server (`/mcp restart` or start a new
  Claude Code session).

---

## Connection problems (timeout / disconnected)

If tools time out or return a disconnected error without a version mismatch message:

1. Check that the Figma plugin is open and reports Connected (not Connecting or
   error).
2. If the Figma plugin reports an error, close it. Then open it again from the Figma
   canvas. It auto-connects to the relay.
3. If the relay is not running, the server auto-starts it on the first tool call. A new
   session clears stale state.

---

## Presence status block

Every turn starts with an injected `figma_bridge:` YAML block (see
`docs/specs/plugin-presence.md` in the repo, not shipped). The block is passive
awareness. You do not request it. Read it for what it tells you about reachability. Its
`pending_edits` and `pending_edits_state` fields are design-loop tool usage, and
`figma-design` holds them.

- **`online[]`**: the files you can address right now, each with its `fileKey`.
  `current_page` and `selected` say where the user is in that file at this moment.
- **`recently_offline[]`**: a file you were just using went offline since last turn.
  Expect `DISCONNECTED` if you address it now. Re-plan around it, or ask the user to
  open it again. Do not retry blind.
- **`relay: unreachable` or an empty `online: []`**: no Figma files are connected. You
  have nothing to address until one comes online.

---

## Confirm the fix

- `status()` returns a per-file `version` in `joined[]`. The entry for your file
  reports the Figma plugin's version. The versions should match the server's version.
- Run any file tool with the target `fileKey`. The handshake passed if the tool returns
  a result (no `INCOMPATIBLE` or `DISCONNECTED`).
