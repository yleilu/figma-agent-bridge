---
title: "Team-Library Registry"
created: 2026-07-08T20:00:00+08:00
tags:
  - figma-bridge
  - specs
  - libraries
  - registry
  - components
type: spec
related:
  - "[[figma-bridge/docs/specs/component-index]]"
  - "[[figma-bridge/docs/specs/tool-surface]]"
  - "[[figma-bridge/docs/principles]]"
---

# Team-Library Registry

## Requirements

### Purpose
This spec defines the design under the register flow of published team libraries: registration,
storage, the search scope, placement by key, the consumer map and the tools. It layers on the
[[figma-bridge/docs/specs/component-index|Component Index]] engine.

### Intent
1. The components of each published team library that a file registers must be searchable and
   usable in that file alongside its local components, through the same index engine.
2. The registry must hold only published team-library components, because only a published
   component imports by key. A community library is out of scope until someone publishes it as a
   team library. Registration must refuse a home file with no publishable component, with guidance
   to publish the file as a team library first.
3. The registry must read the catalog of a library by opening its home file. It never fetches the
   catalog through REST, because REST needs an explicit credential.
4. Registration must index the catalog of a library one time, on the server, and share that index
   across files. To enable an indexed library in a different file, the system must need no new
   harvest.
5. The set of libraries enabled for a file must be stored in that file, so that the set moves with
   the file and survives sessions.
6. `search_components` for a file must return only the local components and the components of the
   libraries enabled for that file, never the global set, so that libraries of different styles
   are never pickable together.
7. The consumer map must resolve the used published keys of a file in both directions: library to
   consuming files, and file to libraries. It must put each unresolvable or soft-deleted main into
   an explicit unresolved set, and never drop one.
8. A used key that matches no registered library must prompt the user to register that library.
9. The skill of the Claude Code plugin must own the sequencing of the register-flow prompts and the
   guidance to open or publish a file. The tools stay primitives under that skill.

## Design

This spec obeys [[figma-bridge/docs/principles|the principles]], **principles 9 and 10** for honest capability
and **principle 13** for bounded reads. It reuses the record shape, the cache and the `search_components`
tool of the [[figma-bridge/docs/specs/component-index|Component Index]] engine.

### Overview

Serves intent 1.

A file can use components from **published team libraries**. The Figma Plugin API cannot enumerate a
team library's components from a consuming file. `teamLibrary` exposes variables only. A remote
instance carries no library identity. This system therefore maintains the set of a file's
libraries. The same engine indexes a registered library's catalog and the local components. That
library's components are therefore searchable and usable alongside the local ones.

### Scope

Serves intents 2 and 3.

**Covers:** registering, listing and removing published team libraries per file. It also covers
file-scoped search over the enabled libraries, placing a component by key, and a consumer map.

**Does not cover:**
- **Community libraries.** A community component is unusable by key until someone publishes it as
  a team library. To adopt a community kit, the user duplicates it and publishes it first. The kit
  is then a team library, and this design applies.
- **REST full-catalog fetch.** It would require an explicit credential. The catalog is read by
  opening the library's home file instead.

### Taxonomy addition

Serves intents 1 and 7.

Beyond the local components and instances of [[figma-bridge/docs/specs/component-index|the index]],
a **team-library component** is a remote component from a published team library. An instance is
the only evidence of it in a consuming file. An instance whose resolved main is remote reveals a
used team-library component and its published `key`. That instance reveals no library identity.

### Registering a library

Serves intents 2 and 4.

To index a library, the user opens its **published home file**. The agent then scans that file and
keeps only published components (`getPublishStatusAsync`). The home file opens with file access
alone, and no paid plan. For example, *right-click an instance → Go to main component*, or open the
file from the file browser. If no component is publishable, `register_library` refuses the
registration. The refusal carries guidance to publish the file as a team library first.

- Three things identify a registered library: its `fileKey`, its name, and the set of its
  published component keys. A published component key is globally unique, and consumption matching
  uses it.
- Registration indexes the catalog once, server-side and shared. Registration also enables the
  library for the current file. To enable an already-indexed library in another file, the system
  needs no re-harvest.

### Storage

Serves intents 4 and 5.

- A file's **enabled libraries** go to `figma.root.setPluginData`. That store is file-scoped. It
  rides with the file, and it survives sessions.
- **Harvested library indexes** stay server-side. The server keys them by `fileKey` and reuses them
  across files.

### Search scope

Serves intent 6.

`search_components` for a file returns that file's local components. It also returns the components
of the libraries enabled for that file. It never returns the global set. Libraries of different
styles are therefore never pickable together. An index entry from a library carries
`source: 'team-library'`.

### Using a component

Serves intents 1 and 2.

`importComponentByKeyAsync(key)` places a component. `importComponentSetByKeyAsync` places a
`COMPONENT_SET`. Import requires only two things: the component is published, and the user has
access. Import does not require the library to be enabled in the target file. Import runs in a
file other than the library's home file. A "no published component with that key" result means
the component is not published.

### Consumer map

Serves intents 7 and 8.

A scan of a file's `INSTANCE` nodes resolves the **used published keys** and their counts. The
system matches those keys against the file's enabled libraries. The result holds both directions:
`{ library → consuming files }` and `{ file → libraries }`. A used key that matches no registered
library prompts the user to register it. An unresolvable main goes to an explicit **unresolved**
set. A soft-deleted main goes there too. The system drops neither one.

### Register flow (user side)

Serves intents 4, 5, 8 and 9.

The user reasons in one question: *"which libraries can I use in this file?"* The answer has two
levels. A **registered** library is indexed and cached globally. A library **enabled for this file**
is on for that file, and the file stores that state. Operations:

- **list.** The libraries enabled here, the libraries available to enable, and the libraries used
  but not registered. A library available to enable is already indexed elsewhere.
- **register.** The user opens the library's home file. The agent harvests its published components
  and indexes them. The agent then enables the library for the working file.
- **enable.** Enable an already-indexed library for this file. This needs no re-open and no
  re-harvest.
- **use.** `search_components`, then place by key.
- **remove / refresh.** Disable a library for this file. Or re-open its home file to re-harvest.

The agent orients itself by `figma.root.name`, to check which file it is indexing. The agent also
turns the consumer map into a nudge. A file that already uses an unregistered library prompts
registration. The **Claude Code plugin's skill** owns the sequencing of these prompts and the
guidance to open or publish a file. The tools below are its primitives.

### Tool surface

Serves intents 2, 4 and 5. Serves tool-surface intent 1, and overview intents 5 and 12.

All tools take `fileKey` and obey `overview.md`'s `{error, code}` envelope. `register_library`,
`unregister_library` and `list_libraries` are **first-party** tools. No `figma.*`
library-enumeration exists. `tool-surface.md` classifies them as non-facade, like `record_feedback`.
They stay outside the `figma.*` tool-count invariant.
[[figma-bridge/docs/specs/overview|overview.md]] declares every error code below in its single
authoritative `ErrorCode` enum. That enum includes `LIBRARY_UNPUBLISHED` and `WRONG_FILE`.

| Tool | Contract | Error codes |
|---|---|---|
| `register_library` | `{fileKey, name}` (run in the library's home file) → harvest published, register, enable for `fileKey` | `INVALID_PARAM`, `LIBRARY_UNPUBLISHED`, `WRONG_FILE` |
| `unregister_library` | `{fileKey, libraryFileKey}` → disable / remove | `INVALID_PARAM`, `NODE_NOT_FOUND` |
| `list_libraries` | `{fileKey}` → `{ enabled[], available[], usedButUnregistered[] }` with per-library status | `INVALID_PARAM` |

`search_components` gains the `source: 'team-library'` results and the enabled-library scope
described above. [[figma-bridge/docs/specs/component-index|Component Index]] defines that tool.

### Design constraints

Serves intents 2 and 3.

Figma Plugin API facts that shape this design:

- No API enumerates a team library's components from a consuming file. `teamLibrary` is
  variables-only. A library's catalog is read by opening its home file.
- Only published components import by key across files. The registry is team-libraries-only,
  and the harvest filters by publish status.
- Import requires published + access, not the library enabled in the target file.
- A team library's home file opens with file access alone, and no paid plan. To publish a
  library, the user needs a paid plan.
- No REST credential is reachable from the `figma` object. A REST path would require an
  explicit token. The design therefore uses the Figma plugin route that opens the home file.

## Acceptance criteria

- [ ] `register_library` in a home file with no published component fails with `LIBRARY_UNPUBLISHED`, and the error text tells the user to publish the file as a team library (intent 2).
- [ ] A library that file A registers appears in `list_libraries` of file B under `available[]`, and its enable in file B runs no harvest (intent 4).
- [ ] After a close and a reopen of the Figma plugin, `list_libraries` of a file returns the same `enabled[]` as before (intent 5).
- [ ] In a file that enables no library, `search_components` returns no result with `source: 'team-library'` (intent 6).
- [ ] In a file that holds an instance whose main is unresolvable or soft-deleted, the consumer map lists that main in the unresolved set (intent 7).
- [ ] In a file that uses a published key of an unregistered library, `list_libraries` lists that library under `usedButUnregistered[]` (intent 8).
- [ ] `grep -cE "'(LIBRARY_UNPUBLISHED|WRONG_FILE)'" packages/server/src/errors.ts` prints `2` or more (intent 2).
