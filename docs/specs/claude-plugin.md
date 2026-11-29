---
title: Claude Code Plugin & Zero-Config Distribution — Design Spec
created: 2026-07-06T16:00:00+08:00
tags:
  - figma-bridge
  - spec
  - plugin
  - distribution
  - installation
type: spec
related:
  - '[[figma-bridge/docs/specs/overview]]'
  - '[[figma-bridge/docs/specs/tool-surface]]'
  - '[[figma-bridge/docs/specs/feedback-system]]'
  - '[[figma-bridge/docs/specs/plugin-presence]]'
  - '[[figma-bridge/docs/specs/change-feed]]'
  - '[[figma-bridge/docs/specs/dev-ops]]'
  - '[[figma-bridge/docs/deferred-capabilities]]'
---

# Claude Code Plugin & Zero-Config Distribution

## Requirements

### Purpose
This spec governs the packaging and distribution layer of the Claude Code plugin: what the package
holds, how a host resolves and copies it, and where the Figma payload lands. It wraps the tool
surface and the tool contract for install, and it changes neither.
[[figma-bridge/docs/specs/dev-ops|dev-ops.md]] §3 owns the install routes.

### Intent
1. A user must install one Claude Code plugin, import the Figma plugin manifest once and open the
   Figma plugin, and then everything must work. The user never edits a config and never needs the
   words MCP, relay, channel or port.
2. After install time, the Claude Code plugin must download nothing and install no runtime. When
   `bun` is not on the PATH, it must report a clear error.
3. The repository must be a git-sourced Claude Code marketplace that lists one Claude Code plugin,
   through an npm-sourced entry that pins the exact package version.
4. The published package must hold the whole agent-side product, so that one install delivers each
   agent-side piece.
5. The published package must be inert: no dependencies, no optional dependencies, no install
   scripts and no lockfile.
6. The packaged `PreToolUse` hook must inject the session identity, and on a subagent call the
   agent identity, into each call to the figma-bridge MCP tools in both install namespaces.
7. When a session ends, the packaged `SessionEnd` hook must remove the Change Feed count files of
   that session.
8. On a route without the packaged hooks, each hook feature must be inert, with nothing written
   and nothing read, never half-working.
9. Each shipped agent must reach the figma-bridge MCP tools in both install namespaces.
10. The Figma plugin payload must live at a stable path that the user owns, so that the user
    imports it once and an upgrade needs no re-import.
11. Each kind of guidance must live in exactly one owner skill, as the skill charter assigns it.
12. `figma-design` must teach how to operate the tool surface, and it must never encode a visual
    taste or a house style.
13. `figma-designer` must review its own build with the `figma-reviewer` skill before it calls the
    build done.
14. `figma-feedback` must record one item for each distinct tool friction, must never record an
    expected error, and must let the task continue with no derail.
15. The end-of-work review gate must show one fixed three-way choice for the whole batch: _Yes,
    send_, _Not now_ and _Delete_, in that order. _Yes, send_ is the default, and _Delete_ is
    never the default.
16. The reviewer must report first and must never change the design on its own. It edits the
    design only after the user approves.
17. `figma-connection` must guide the main agent from a connection symptom or a version symptom to
    a diagnosis and a recovery.
18. `figma-setup` must create `figma-bridge-prefs` only on explicit opt-in of the user, from a
    template that can never load as a live skill.
19. The server and the relay must ship as one artifact, so that no install bootstraps a separate
    relay.

## Design

This spec does not change the tool surface. It does not change the tool contract in
[[figma-bridge/docs/specs/overview|overview.md]].
[[figma-bridge/docs/specs/tool-surface|tool-surface.md]] is authoritative for the tool surface's
count.

### 1. Goal & non-goals

Serves intents 1 and 2.

**Goal.** The user installs one Claude Code plugin. The user opens the Figma plugin. Everything
works. The user never learns what "MCP", "relay", "channel", or "port" mean. The user never edits
a config. Bun is the one prerequisite. The README documents a one-line check-install.
The Claude Code plugin does not auto-install a runtime. Claude Code needs `npm` only at install
time, to download the published package (§5).

**The two things a user does:**

1. Install the Claude Code plugin with
   `/plugin install figma-agent-bridge@figma-agent-bridge` (see §3).
2. Import the Figma plugin manifest that `figma-setup` names. Import it once (§5.1). Then open
   the Figma plugin in Figma desktop. The Figma plugin auto-connects.

**Non-goals.** A toolchain-free route is a non-goal. Bun is a prerequisite of every route.
[[figma-bridge/docs/specs/dev-ops|dev-ops.md]] §3.1 introduces the routes and their prerequisites,
and it states the trade-off that follows. The deployment of the anonymous Send → GitHub path,
its CloudFlare Worker, is also out of scope. Local capture is the built-in path, per
[[figma-bridge/docs/specs/feedback-system|feedback-system.md]]. A true one-click `claude://`
install is also out of scope. No such scheme exists (see §3). A Figma Community publish is not
offered. The Figma plugin arrives by manifest import on every route.
[[figma-bridge/docs/specs/dev-ops|dev-ops.md]] §3.8 holds the option set and the reason.
[[figma-bridge/docs/deferred-capabilities|deferred-capabilities.md]] tracks the plan that would
lift the constraint.

### 2. End-user experience

Serves intent 1.

```mermaid
flowchart TB
    subgraph Once["One-time"]
        direction LR
        A["/plugin install<br/>figma-agent-bridge"] --> B["npm package fetched<br/>server + skills + Figma payload"]
        B --> C["import Figma<br/>plugin manifest"]
    end
    subgraph Every["Every use"]
        direction LR
        D["open Figma plugin"] --> E["auto-connect relay"]
        E --> F["build me a dashboard"]
        F --> G["figma-designer builds it"]
    end
    Once --> Every
```

### 3. Distribution model — repo _is_ the marketplace

Serves intent 3.

The existing repo `yleilu/figma-agent-bridge` is also a Claude Code **marketplace**. That is the
pattern `anthropics/claude-plugins-official` uses for its first-party plugins.

The marketplace is git-sourced. `.claude-plugin/marketplace.json` at repo root is a
git/GitHub-sourced Claude Code marketplace. That is the only kind the platform supports. A
marketplace cannot be npm-sourced. Only an entry for a Claude Code plugin can be npm-sourced.
`marketplace.json` lists one Claude Code plugin.

The Claude Code plugin's entry is npm-sourced. The entry names the published package. The
entry also names the exact version to install. `source` is an object, not a bare string. The
source kind is a `source` field inside that object. `package` is meaningful only inside that
object:

```json
{
  "name": "figma-agent-bridge",
  "displayName": "Figma Bridge",
  "description": "Build and review Figma designs with an AI agent.",
  "source": {
    "source": "npm",
    "package": "figma-agent-bridge",
    "version": "<version>"
  },
  "version": "<version>"
}
```

The entry's own `version` stands next to the source's version. Both carry the version of record
(§5). npm resolves the source's version. The host lists the entry's version. The release that
stamps them writes both, next to the Claude Code plugin's manifest
([[figma-bridge/docs/specs/dev-ops|dev-ops.md]] §6.3).

Claude Code resolves that entry at install time. Claude Code runs npm to download the package.
Claude Code then copies the package into its own per-version cache for the Claude Code plugin.
The delivery mechanism and everything the package holds are in §5.

**Install commands.** The README documents them. There is no official `claude://` one-click deep
link. A README badge may link to these two lines. The click
itself does not install:

```
/plugin marketplace add yleilu/figma-agent-bridge
/plugin install figma-agent-bridge@figma-agent-bridge
```

The `figma-agent-bridge@figma-agent-bridge` slug is `<plugin-name>@<marketplace-name>`. The
marketplace name comes from this repo's `marketplace.json`. The Claude Code plugin's name comes
from the package's `plugin.json`. Both names are `figma-agent-bridge`, so the slug repeats the
name.

### 4. Directory layout

Serves intents 4, 6, 7, 8 and 9. The identity hook also serves the trust rule of [[figma-bridge/docs/specs/request-envelope|request-envelope.md]].

Nothing that is built is committed. The release builds the server bundle and the Figma plugin
payload. Both travel inside the published package (§5). The repo tree and the package tree
therefore differ. This section gives both trees.

**(a) The repo.**

```
figma-agent-bridge/                       repo == marketplace
├── .claude-plugin/
│   └── marketplace.json                  lists the plugin, source: "npm"
├── plugin/                               the package source (NOT a Bun workspace pkg)
│   ├── .claude-plugin/
│   │   └── plugin.json                   name + version (both required) + description/author/…
│   ├── package.json                      npm metadata — name + version + bin; no deps, no scripts (§5)
│   ├── .mcp.json                         mcpServers → bin/server.js, run with bun
│   ├── skills/
│   │   ├── figma-design/SKILL.md         + references/ (§6.1)
│   │   ├── figma-feedback/SKILL.md       + references/ (§6.3)
│   │   ├── figma-reviewer/SKILL.md       + references/ (§6.4)
│   │   ├── figma-connection/SKILL.md     + references/ (§6.6)
│   │   └── figma-setup/SKILL.md          + references/figma-bridge-prefs-template/ (SKILL.md.tmpl + references/) (§6.7)
│   ├── agents/
│   │   ├── figma-designer.md             frontmatter: model: (no tools: — inherit all, §6.2)
│   │   └── figma-reviewer.md             (§6.5)
│   ├── hooks/
│   │   ├── hooks.json                    PreToolUse → inject session_id (+ agent_id/agent_type on subagent calls); UserPromptSubmit → presence status block (§ plugin-presence.md)
│   │   └── identity, presence, …         the hook scripts (extensionless)
│   └── README.md                         install + bun prerequisite check + Figma-plugin-import steps
├── packages/                             the Bun monorepo
│   ├── server/                           → MCP stdio server
│   ├── relay/                            → shared relay (§8)
│   └── figma-plugin/                     → the Figma plugin: manifest + code/UI build
├── scripts/
│   ├── build-bundle.sh                   bun build --target=bun → the package's bin/server.js
│   └── stamp-version.ts                  stamps the one version of record into every artifact
├── .github/workflows/release.yml         tag → gate → build → publish the package + the fig-plugin archive
└── LICENSE                               the project's licence — source of truth for the packaged copy
```

The package's `bin/server.js` and `figma-plugin/` have no counterpart in this tree. They are build
outputs. The release adds them when it assembles the package. The package's `LICENSE` is a build
output too, but a copied one. The `LICENSE` at the repo root is the single source of truth. The
release copies it to `plugin/LICENSE`, so the tree holds no duplicate.

**(b) The published package.** The registry serves it. Claude Code copies it into its own
per-version cache for the Claude Code plugin. `${CLAUDE_PLUGIN_ROOT}` resolves to the package's
root:

```
figma-agent-bridge/                       == the installed plugin root
├── .claude-plugin/
│   └── plugin.json                       name + version (version REQUIRED — §5, lockstep)
├── package.json                          name + version + a `bin` entry → bin/server.js;
│                                         no dependencies, no scripts (§5)
├── .mcp.json                             mcpServers → bin/server.js, run with bun
├── bin/
│   └── server.js                         deps-inlined Bun JS bundle of the server + relay
├── skills/                               the five skills (§6)
├── agents/                               figma-designer, figma-reviewer
├── hooks/                                hooks.json + its scripts
├── figma-plugin/                         the built Figma plugin payload (§5.1)
│   ├── manifest.json
│   └── dist/
│       ├── code.js
│       └── ui.html
├── README.md
└── LICENSE
```

These are the conventions of real Claude Code plugins. `.mcp.json` at the Claude Code plugin's root
holds the MCP config, and `plugin.json` never holds it inline. `plugin.json` sets only
`name, displayName, description, version, author, homepage, repository, license, keywords`.
`version` is required, not optional (§5). The Claude Code plugin ships no `commands/`, and its
surfaces are skills, agents and hooks.

Skills are `skills/<name>/SKILL.md`. Agents are flat `agents/<name>.md` files with a `model:`
frontmatter. An agent sets no `tools:`. It inherits all tools. A bare-name allowlist does not
resolve the MCP tools (§6.2). Hooks are `hooks/hooks.json` + sibling scripts, and the scripts are
extensionless to avoid Windows auto-`bash` mangling.

`hooks.json` holds two **core** hooks. Feature specs add more, and the end of this section names
them.

The first core hook is a `PreToolUse` hook. Its matcher is scoped to the figma-bridge MCP tools
across both install namespaces (`mcp__(figma-bridge|plugin_figma-agent-bridge_figma-agent-bridge)__.*`).
The hook injects its native `session_id` into each MCP call's arguments. On a
subagent-originated call the hook also injects `agent_id`/`agent_type`. These are the reserved
`sessionId`/`agentId`/`agentType` headers (see
[[figma-bridge/docs/specs/request-envelope|request-envelope.md]]). It must be the only
`PreToolUse` hook that rewrites these arguments. Parallel rewriters race.

The second core hook is the `UserPromptSubmit` presence hook. It injects the always-on status
block. The status block reports Figma-plugin availability, file availability and pending user
edits. That awareness of the Figma plugin and the file is passive. The hook uses its native
`session_id`, the same value the `PreToolUse` hook injects.
[[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]] specifies the hook. That spec also
holds the change-feed count ([[figma-bridge/docs/specs/change-feed|change-feed.md]]).

Beyond these two core hooks, the status monitor
([[figma-bridge/docs/specs/status-monitor|status-monitor.md]]) registers three more `hooks.json`
entries: `Stop`, `SubagentStop` and `SessionEnd`. They serve the per-agent status lifecycle, and
that spec owns them.

The `SessionEnd` entry has a second responsibility beyond that lifecycle. It removes this
session's Change Feed count files (`changes/<file>/<sanitized session_id>.json`). Those files are
the per-session mirror that the presence hook reads. `SessionEnd` is the one packaged hook that
fires with a native `session_id`, exactly when that session's mirror stops being meaningful.

That sweep does not cover the session-agnostic `_unattributed` sentinel. No session holds it, so
no session ending can retire it. The server removes its own sentinel on clean shutdown. A reader
treats a sentinel older than its TTL as no signal at all. The reader decides staleness on the
record's `updatedAt`, not on the file's existence.
[[figma-bridge/docs/specs/change-feed|change-feed.md]] owns the record, the path and the TTL.

The feedback system ([[figma-bridge/docs/specs/feedback-system|feedback-system.md]]) adds no
hooks. Its end-of-work review is an agent-driven finish-step, and the `figma-design` skill holds
it. The main agent offers the review when a unit of work recorded new friction. The review is not
a `Stop` hook. See [[figma-bridge/docs/specs/feedback-system|feedback-system.md]].

**Routes without the packaged hooks.** The packaged `PreToolUse` matcher covers both MCP
namespaces. Those are the namespace of the Claude Code plugin install and the dev or manual
`figma-bridge` one. The injector is therefore not inert on the dev route. The injector is absent
only where the user has not installed the Claude Code plugin itself. Those routes are the
from-source route and the standalone-server route.

On such a route no packaged hook fires. Nothing injects `sessionId`, `agentId` or `agentType`.
Nothing injects a status block. Nothing writes the count mirror, and nothing reads it. Those
hooks' features are inert by construction on such a route, with nothing written and nothing read,
rather than half-working.

A developer on such a route who wants identity attribution adds the equivalent hook to their
project `settings.json` or user `settings.json`. If the developer does not add it, the reserved
`sessionId`, `agentId` and `agentType` fields simply stay absent:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "mcp__figma-bridge__.*",
        "hooks": [
          {
            "type": "command",
            "command": "\"${CLAUDE_PROJECT_DIR}/plugin/hooks/identity\""
          }
        ]
      }
    ]
  }
}
```

### 5. Packaging & delivery — the npm-published plugin

Serves intents 2, 4 and 5, and [[figma-bridge/docs/specs/dev-ops|dev-ops.md]] intents 15 and 17.

The Claude Code plugin ships from npm. The marketplace's entry for it is npm-sourced (§3).
Claude Code resolves that entry at install time. Claude Code runs npm to download the package.
Claude Code then copies the package into its own per-version cache for the Claude Code plugin.

Git therefore never holds the built server. The release publishes the built server to the
registry inside the published package. The server arrives when the user installs.

The package holds the whole agent-side product (tree: §4b). It holds `plugin.json` (name and
version), `package.json`, `.mcp.json` and `bin/server.js`. `bin/server.js` is the deps-inlined
Bun JS bundle of the server and the relay, built with `bun build --target=bun`. The package also
holds the five `skills/`, the two `agents/` and `hooks/` (`hooks.json` + its scripts). It holds
the built `figma-plugin/` payload (§5.1), `README.md` and `LICENSE`. One install delivers every
agent-side piece.

`package.json` declares a `bin` entry that names `bin/server.js`. A package runner can
therefore also start the server straight from the registry. That is the standalone-server route.
The `bin` key carries the package's own name, `figma-agent-bridge`. A package runner therefore
resolves the command from the package name alone, and there is no second name to learn.

The release builds the bundle with `--target=bun`, so that runner must be Bun's. A Node-based
runner cannot run it. A `bin` entry is neither a dependency nor an install script. It therefore
does not touch the inert constraint below.

The package is inert: no dependencies, no `optionalDependencies`, no install scripts, no
lockfile. This is a deliberate constraint, not an accident. Claude Code runs a post-copy
dependency-install step for a package that holds dependencies or a lockfile. That step's
behaviour varies with the user's npm version, and its failure is silent. The Claude Code plugin
installs and enables, but its server never starts.

An inert package has no such failure mode. The release inlines every dependency into
`bin/server.js` at build time. That is what earns the package the right to declare none.

`.mcp.json` starts the bundle with the user's `bun`:

```json
{
  "mcpServers": {
    "figma-agent-bridge": {
      "command": "bun",
      "args": ["${CLAUDE_PLUGIN_ROOT}/bin/server.js"]
    }
  }
}
```

`.mcp.json` at the Claude Code plugin's root is the one reliable location. The platform drops
inline `mcpServers` in `plugin.json` (Claude Code #16143). The platform also drops `mcpServers`
in `.claude/settings.json` (#32145). `${CLAUDE_PLUGIN_ROOT}` resolves to the installed directory
of the Claude Code plugin. That directory is the per-version cache copy of the package, and it
holds the bundle. That directory is never removed apart from the Claude Code plugin.

Bun is a documented prerequisite. Claude Code needs npm only at install time.
The Claude Code plugin does not auto-install a runtime. Auto-installing inside a hook is a
cross-platform minefield, especially on Windows. Instead the README documents a one-line
check-install (`curl -fsSL https://bun.sh/install | bash` or equivalent).
The Claude Code plugin reports a clear error when `bun` is not on the PATH.

Every route runs on the user's own Bun ([[figma-bridge/docs/specs/dev-ops|dev-ops.md]] §3.1). The
shipped server therefore always runs on the same runtime it is built and tested against. `npm` is
not a runtime dependency. It runs once, when Claude Code resolves the npm-sourced entry, and it
never runs again.

**Version lockstep.** There is one version of record. `plugin.json`'s version, the npm package
version and the marketplace entry's version are always equal. `plugin.json` must carry a version.
Claude Code derives the Claude Code plugin's cache directory from that version. A missing version
therefore collapses every release into a single directory.

The match between the Claude Code plugin and the server is therefore structural. The server
bundle and the Claude Code plugin's metadata are the same artifact, shipped together. The version
handshake checks the match between the Figma plugin and the server at connect time (principle 2,
[[figma-bridge/docs/specs/version-handshake|version-handshake.md]]).
[[figma-bridge/docs/specs/dev-ops|dev-ops.md]] holds the pipeline that stamps that version, builds
the artifacts and publishes them. A release pull request merging starts that pipeline, and the
pipeline tags the commit it stamps.

**No bootstrap hook.** Nothing is downloaded at session start or on first run. Claude Code
resolves the entry once, at install time. The only packaged core hooks are the `PreToolUse`
identity injector (`session_id` + subagent `agent_id`/`agent_type`) and the `UserPromptSubmit`
presence hook. The status monitor adds `Stop`/`SubagentStop`/`SessionEnd` (see §4 / `hooks.json`
and [[figma-bridge/docs/specs/status-monitor|status-monitor.md]]).

**Production config.** The feedback Worker URL is a build-time constant of the server bundle.
`bun build --define` writes it into the bundle. Nothing else accompanies the URL. A distributed
artifact cannot safely hold a shared secret, and such a secret is extractable. The anonymous path
therefore ships no client credential at all. The Worker gates itself with per-IP rate limiting
instead. See [[figma-bridge/docs/specs/feedback-system|feedback-system.md]].

Install routes are not specified here. The route set, what each route delivers, its
prerequisites and its steps have one owner, [[figma-bridge/docs/specs/dev-ops|dev-ops.md]] §3.
This spec owns only the packaging mechanism the routes consume: what the package holds, the inert
constraint, the npm source and the Figma payload.

The routes depend on one packaging fact. The from-source path touches no package. Nothing this
section describes reaches that path. The from-source path runs the server from the repo under
Bun.

**Integrity & trust.** The server ships inside the installed Claude Code plugin. The server is not
a repo-controlled `.claude/settings.json` hook, the RCE vector in CVE-2025-59536. The server's
integrity comes from the registry. The published package is immutable at its version. The
marketplace entry pins that exact version. The Claude Code plugin's metadata and the handshake
report that same version. There is therefore no separate checksum step to get wrong.

**Reference plugins to use as a model:** `confluentinc/claude-code-confluent-plugin` (a local
server + env expansion in `.mcp.json`) and `slackapi/slack-mcp-plugin`
(the official Claude Code plugin structure).

#### 5.1 The Figma plugin payload

Serves intent 10.

The package holds the built Figma plugin: `manifest.json` plus `dist/code.js` and `dist/ui.html`.
`figma-setup` (§6.7) materialises the payload at a stable, user-owned location. The reason is the
Claude Code plugin's own install directory: it is version-keyed and ephemeral. Figma, meanwhile,
stores absolute paths to the files it imports:

```
~/.figma-agent-bridge/
├── versions/<version>/     manifest.json + dist/{code.js, ui.html} — per-version copy: history, rollback
└── figma-plugin/           a REAL directory holding the active version's files
    ├── manifest.json
    └── dist/
        ├── code.js
        └── ui.html
```

The user imports `~/.figma-agent-bridge/figma-plugin/manifest.json` into Figma once. On an
upgrade, `figma-setup` copies the new version's files over those same paths. Figma re-reads its
registered files on each run, so Figma reads the new code without a re-import.

The shape follows from four constraints:

1. Figma persists absolute paths. Those are the manifest plus the code and UI files, resolved at
   import time.
2. Figma re-reads those files on each Figma plugin run. New content at a stable path therefore
   upgrades the Figma plugin in place.
3. `figma-plugin/` is a real directory, not a symlink. Figma records either a symlink's own path
   or its resolved target, and which one it records is unspecified. A resolved target would
   silently defeat the indirection.
4. `figma-setup` copies the files. It never symlinks them into the Claude Code plugin's install
   directory. That directory is ephemeral and reclaimed.

A stale payload is safe. The version handshake refuses a mismatched Figma plugin loudly
(principle 2, [[figma-bridge/docs/specs/version-handshake|version-handshake.md]]).

### 6. Components

Serves intents 4 and 11.

**At a glance.** The Claude Code plugin holds five skills (the knowledge) and two agents (the
executors). This section introduces each skill before the agents that consume it.
`figma-designer` (§6.2) is the one exception. It forward-references the feedback skill and the
reviewer skill below:

| Concern                       | Skill                     | Agent                                                          |
| ----------------------------- | ------------------------- | -------------------------------------------------------------- |
| Build                         | `figma-design` (§6.1)     | `figma-designer` (§6.2) — consumes all three build-loop skills |
| Report _tool_ friction        | `figma-feedback` (§6.3)   | — (mechanics fold into the skill. Taste → figma-bridge-prefs)   |
| Review the _design_           | `figma-reviewer` (§6.4)   | `figma-reviewer` (§6.5)                                        |
| Diagnose connection / version | `figma-connection` (§6.6) | — (main-agent guidance)                                        |
| Set up Figma; customize style | `figma-setup` (§6.7)      | — (materialises the Figma payload; authors `figma-bridge-prefs`, not shipped) |

#### 6.0 Skill charter — what goes where

Serves intent 11.

This section makes the [[figma-bridge/docs/principles|principle 14]] partition concrete for each skill. It
states what each skill holds, and what each skill must route to another owner. This is the
boundary the other subsections implement.

| Skill                                      | Purpose                               | Holds                                                                                                                                                                                                              | Never holds (→ goes to)                                                                                                                                                                                                                                        |
| ------------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `figma-design`                             | Build well                            | tool mechanics, call patterns, limits; how to read the turn-start presence block (when the drain is worth a call, what a broken baseline obliges); the **basic** level of the three pillars — design-system-first + component-first + everything-responsive; the naming **floor** (meaningful, non-default)                                                                | concrete values (tokens/scale/ramp/naming convention) + strict levels → `figma-bridge-prefs`                                                                                                                                                                   |
| `figma-reviewer`                           | Find issues                           | review _how-to_ (inspect/enumerate/report, the seven dimensions' mechanics — responsiveness's squeeze probe included) + the non-overridable floor it owns: **verification discipline + destructive-op safety** + default-name detection + internal-consistency | All concrete standards come from the loaded `figma-design` + `figma-bridge-prefs`. The accessibility thresholds (WCAG/contrast/touch/text-size) specifically come from `figma-bridge-prefs` **only** (figma-design ships zero a11y). The reviewer defines none. |
| `figma-feedback`                           | Report _tool_ friction                | bug/proposal categories, formats, high-value litmus, `record_feedback` mapping; the fold-back fork                                                                                                                 | design critique → `figma-reviewer`; preference content → `figma-bridge-prefs` via `figma-setup`                                                                                                                                                                |
| `figma-connection`                         | Diagnose/recover connection & version | symptoms → diagnosis → recovery                                                                                                                                                                                    | anything design/build/review; the presence block's drain mechanics → `figma-design`                                                                                                                                                                                                                                   |
| `figma-setup`                              | Set up Figma; author + update `figma-bridge-prefs` | materialising the packaged Figma plugin payload + the import path (§5.1); the instantiate / tailor / update / scope flow                                                                               | the preference **values** (the user's, in `figma-bridge-prefs`)                                                                                                                                                                                                |
| `figma-bridge-prefs` _(user, not shipped)_ | The user's durable preferences        | concrete values, the **strict** levels, house review standards, **the accessibility thresholds (WCAG AA default)**                                                                                                 | tool mechanics; the shipped floor (verification + destructive-op safety)                                                                                                                                                                                       |

Decision rule. A concrete value, a taste and a strict standard go to `figma-bridge-prefs`. The
accessibility thresholds are such a standard. How-to-build goes to `figma-design`. How-to-review
goes to `figma-reviewer`. The verification floor and the destructive-op floor go there too.
Reporting tool friction goes to `figma-feedback`. Connection and version go to
`figma-connection`.

#### 6.1 Skill — `figma-design`

Serves intents 11 and 12.

Purpose: teach the agent how to operate the tool surface well. The skill deliberately does not
encode visual taste or a house style. How the outcome looks is the user's to specify, per request.
This keeps the skill durable. Principles and mechanics age well. Baked aesthetics do not. The
skill covers the full surface: create, inspect, and edit. That includes the user's current
selection. There is no create-only-vs-edit split.

**Start-of-work guard:** Is there a design system? Design-system-first is a decision, not a
mandate. Before building, detect whether the file already uses one. The traces of systematic
design are local variables (design tokens), shared styles, or components in use.

- **Found one → adopt it by default.** Reuse and extend its tokens, styles and components. That
  is the single source of truth. Never duplicate what already exists.
- **None found → the user's call.** Offer to establish a design system, but do not impose it. For
  a quick one-off or a mockup, direct values are fine. Ask when it is unclear which the user
  wants.

**Principles** (how to work once a design system is in play):

- **Single source of truth.** Reuse tokens and components. Never duplicate.
- **Component-first.** Repeated elements become components.
- **Do not hardcode a value that has a token.** Bind the variable, or apply the style.

**Operating rules** (run smoothly and cheaply):

- **Reuse before create.** Search for an existing component or token before you create a new one.
- **"check my selection"** → `inspect` the selection. Then describe it. Read it. Do not assume it.
- **Mind token usage.** Batch the calls. Prefer scoped reads. Do not re-scan the whole document.

**Reading the turn-start presence block.** Every turn opens with the injected `figma_bridge:` block
([[figma-bridge/docs/specs/plugin-presence|plugin-presence.md]]). Its per-file `pending_edits` and
`pending_edits_state` fields say what the user changed since the last drain. What to do about them
is tool usage (principle 14), which is how the agent operates this surface. That reading has no defensible
alternative, so the design loop holds it, and the connection skill (§6.6) does not:

- **`pending_edits > 0`** → call `pull_changes({fileKey})` before you act on that file's existing
  nodes. The user edited them since your last read. Acting blind risks clobbering the change.
- **`pending_edits_state: gap`** → the change feed lost part of the history. Drain it. Then re-read
  what you already hold. What came back cannot be assumed to be everything that happened.
- **`pending_edits_state: no_baseline`** on a file you have not read yet obliges nothing. The reads
  you were going to make are the baseline.
- **Both fields absent** → "unknown, no signal". Never read the two fields as `0`.

How often to re-check beyond that is a preference, and `figma-bridge-prefs` holds it. A re-read
before every batch, and not only before a destructive op, is one such preference.

**Mechanics, with examples.** The fiddly calls an agent gets wrong repeatedly ship with exact code
snippets. These snippets are tool-usage patterns, not visual templates:

- Instance-content override: `update_node` on the compound child id `I<inst>;<masterText>`, with
  a full text patch (content, font and color). A text-only patch fails on `raw.trim`.
- `sizing:['FIXED','FIXED']` for fixed frames. Auto-layout defaults to HUG, which collapses the
  frame. The call is needed whenever a frame gets a layout the caller stated. That covers an
  `update_node` that gives an existing frame one. It also covers a create that states its own
  `layout` (for `gap`/`pad`) alongside a `size`. A created frame that states no layout needs no
  such call. The default pins its stated size. A frame that states its own layout owns its sizing
  too (`tool-surface.md`, *Write model → Create / update*).
- `bind_variable` (fills → color vars) and `apply_style` (text → styles), on masters so instances
  inherit. `combine_variants` for variants.
- **Limits to route around:** an `update_component` add does not bind props (`set_instance` text
  is inert → use the override above). There is no `delete_variables` and no `delete_styles`.
  Reuse instead. The rotated bbox and the `get_node` invalid-profile caveats are limits too.

**Workflow spine** (a default, not a mandate): tokens → styles → components → layout →
content → check.

figma-design ships only the basic (reactive) level of the three pillars. The three pillars are
design-system-first, component-first and everything-responsive. A user's `figma-bridge-prefs` may
raise them to a strict (proactive) level. It may also supply concrete values (tokens, spacing
scale, type ramp, naming). Per the extension-point backstop this skill defers to
`figma-bridge-prefs` when installed. See
[[figma-bridge/docs/specs/customization|customization.md]] (principle 14).

**Verification discipline:** `export` PNG plus a `get_node` or `inspect` read-back. The read-back
proves the `var(…)` bindings and the `INSTANCE` types.

**Structure** (progressive disclosure, per the convention of real Claude Code plugins):

- `SKILL.md` holds the principles, the operating rules, the workflow spine and the verification.
- `references/mechanics.md` holds the tool-usage patterns with examples, and the limits.
- `references/components.md` holds the component-modeling doctrine. It states what becomes a
  component, and when (before placement). It states variants vs booleans, and slots vs visibility
  toggles. It states the sequencing: complex components last, research first.
- `references/grammar.md` holds a self-contained snapshot of the atom value formats. The installed
  Claude Code plugin does not ship `docs/specs/expression-formats.md`, so this cannot be a live
  pointer. Author it from that spec. Keep it in sync.

#### 6.2 Agent — `figma-designer`

Serves intents 9 and 13.

A subagent that consumes `figma-design`. Loop: request → plan → build through the MCP tools →
`export` and read-back check → self-review → iterate. The plan step is DS → components → layout
→ content. The self-review step uses the `figma-reviewer` skill (§6.4).
Frontmatter sets `model:` (sonnet default, opus for complex compositions). Frontmatter omits
`tools:`, so the subagent inherits all session tools. A bare-name `tools:` allowlist (`connect`,
`create_node`, …) does not resolve to the namespaced MCP tools (`mcp__<server>__*`). Such an
allowlist strips every Figma tool and leaves only the built-ins. Inheriting all is the only form
that attaches the MCP tools across both namespaces. Those two are the Claude Code plugin
namespace (`mcp__plugin_…__*`) and the dev namespace (`mcp__figma-bridge__*`). Inheriting keeps
`Skill` (to load the overlay) and `Read` (to open references). The subagent therefore loads the
user's `figma-bridge-prefs` overlay as its first step, when present. It then reads that overlay's
`house-style.md` (per [[figma-bridge/docs/specs/customization|customization.md]] §7).
The subagent calls `record_feedback` (§7) when it hits a tool limit. The `figma-feedback` skill
(§6.3) guides that call.

#### 6.3 Skill — `figma-feedback`

Serves intents 14 and 15.

The plugin-layer guidance on when and how to report. It is the opinion layer over
feedback-system.md's neutral tools (principle 14). `figma-designer` consumes it automatically, inline, the
moment it hits friction. The main agent consumes it manually, on "file feedback". A separate
feedback agent therefore folds into it. The skill defines two flows, one per category. Each flow
carries a standardized `record_feedback` body format and a worked example. The skill records one
item per distinct issue. It never records expected errors, which are the user's own invalid input.
It continues the task, with zero friction and no derail.

**Recording, then the end-of-work review.** `record_feedback` only captures an item to the local
backlog. It captures mid-task, by whoever hits the friction. That is a `figma-designer` subagent,
or the main agent. `record_feedback` does not send. The user gate is a whole-batch review. The
top-level agent raises it as a wrap-up finish-step, and the `figma-design` skill holds it, not a
hook. The agent raises it when the unit of work recorded new friction. The review is an optional
courtesy, not mandatory. A purely-deferred older backlog does not re-raise on its own.
`AskUserQuestion` is a main-agent affordance, so a subagent only records the item and then reports
it in its report. The agent never asks the user to triage issues one by one:

- **Gate: one three-way choice on the whole batch** (always shown). The gate asks
  `"I hit N tool limitation(s) — ‹a few titles› — what should I do?"`. Report → file all N. Defer
  (or dismiss) → stop. The server sends nothing. The agent removes nothing, and the backlog stays
  for later. Discard → remove all N unsent. For a returning user the Report option carries the
  remembered attribution (_Report as `name <email>`_ or _Report anonymously_). The user therefore
  sees whose account will author the comments. The user-facing presentation is a fixed
  `AskUserQuestion` template, and the skill owns it. Its labels are _Yes, send_ / _Not now_ /
  _Delete_ (= Report / Defer / Discard), in that order. _Yes, send_ is the default, and Delete is
  never the default. The gate is therefore identical every run, and a destructive option cannot be
  fat-fingered. The agent must not reword or reorder it.
- **"Something else":** an add on any Report. The gate always offers a free-text
  _"something else"_, so the user can add one issue in their own words on any Report. The agent
  investigates that text and rewrites it into a proper bug or proposal. The raw text never leaves
  the machine. The agent files the rewritten item as `send_feedback`'s `add`. That offer is
  independent of the first-run attribution step below.
- **Attribution, for first-time users only.** On the first Report the agent asks the user _under my
  GitHub account_ vs _anonymously_. The first Report is the one where the server remembers no
  identity. A login runs the device-flow handshake through `github_auth_start` /
  `github_auth_poll`. The server remembers either choice, so a returning user skips this step and
  Reports straight through.
- **Filing.** Report files every pending item (`send_feedback`) as a comment, and the composed item
  rides `add`. Discard removes every pending item outright (`discard_feedback`). The user chooses
  once for the whole batch. There is no per-item selection.

**BUG:** something is broken or wrong. One signal is a silent no-op: a success result with nothing
changed. Another is an unexpected or confusing error. Another is a result that contradicts the
spec. The last one is skill-misleading: _"I thought I could do X but I can't,"_ where the skill
set a false expectation.

_Body format:_

```
**What I did:** <tool call / action>
**Expected:** <correct behaviour>
**Actual:** <what happened>
**Repro:** <tool + params + result>
```

_Example._ `category: bugs`, `tool: update_component`, title _"update_component adds a TEXT
property but never binds it → set_instance can't change instance text"_:

```
**What I did:** update_component(add TEXT "Label"), then set_instance({Label:"Revenue"}).
**Expected:** the instance's label text becomes "Revenue".
**Actual:** the property is set on the instance but no text node updates — it's bound to nothing.
**Repro:** update_component({componentId, add:[{name:"Label",type:"TEXT",defaultValue:"x"}]})
  → set_instance({instanceId, properties:{Label:"Revenue"}}) → get_node shows unchanged text.
```

**Skill-misleading → correct the skill.** This is a special bug where the miss is the skill's
fault. The skill implied a capability that does not exist (_"I thought I could do X but I can't"_).
The fix corrects this skill's own guidance, not just a tool bug. It folds back like an accepted
shortcut. File it under `bugs` with the misleading line quoted. _Example:_ the skill said
"`set_instance` changes instance text". It does not (the prop is not bound). The skill is
corrected to name the compound-id override. This fold-back is mechanics-only. A taste or
preference correction instead routes to `figma-bridge-prefs` through `figma-setup`. Such a
correction never folds into a shipped skill, and it never rides the feedback rail off-box. See
[[figma-bridge/docs/specs/customization|customization.md]].

**PROPOSAL:** it works, but could be better, or something is missing. One signal is a better
approach ("_doing X this way would be better_"). Another is a shortcut, which is a shorter path to
the same outcome. Another is a missing tool or arg. Another is a lack of docs. The last one is a
feature request.

_Body format:_

```
**Context:** <what I was doing>
**Opportunity:** <better-approach | shortcut | missing tool/arg | missing docs | feature>
**Proposed change:** <concretely what would help>
**Why it helps:** <the benefit>
```

_Example._ `category: proposals`, `tool: set_instance`, title _"set_instance should accept
text overrides in one call"_:

```
**Context:** populating 4 stat-card instances took 12 update_node calls on compound child ids
  (I<inst>;<masterText>) with full text patches.
**Opportunity:** missing arg — no one-call way to set an instance's text content.
**Proposed change:** set_instance({instanceId, text:{"label":"Revenue","value":"$48.2k"}}).
**Why it helps:** N calls → 1; the compound-id + full-patch path is fiddly and error-prone.
```

**Shortcut.** A shortcut is a high-value proposal worth its own shape: a shorter path to the same
outcome. Fold an accepted one back into this skill's recipes.

_Body format:_

```
**Long path:** A → B → C → outcome
**Shortcut:** D → same outcome
**Why it helps:** <fewer steps / simpler / less error-prone>
```

_Example:_ `category: proposals`, title
_"instance text-child id is deterministic — skip the per-instance get_node"_:

```
**Long path:** per instance: get_node(instance) → parse its text-child id → update_node(childId, patch)
**Shortcut:** the child id is deterministic — I<instanceId>;<masterTextNodeId> — build it from the
  master's text-node id captured once; skip the per-instance get_node entirely.
**Why it helps:** N get_node round-trips → 0; one master-time lookup serves every instance.
```

**High-value litmus** (what is worth filing as a proposal). A proposal earns its place when it
does ≥1 of the following. It kills a silent failure or drift. It collapses a repeated A→B→C into
one call. It unblocks a capability that needed a hack. It cuts read tokens on a common path. It
improves read-back fidelity. It removes guesswork, such as least-surprise defaults and semantic
ids over opaque ones. Skip cosmetic ideas, one-off ideas, and cheaply-worked-around ideas.

The eight high-value categories are below. They follow Anthropic's _Writing effective tools for
AI agents_.
`references/high-value-proposals.md` holds the full worked examples.

1. **Workflow consolidation.** Collapse A→B→C into one tool or arg. This is the shortcut,
   generalized.
2. **Token efficiency.** Concise and detailed response formats, bounded and paginated scans, and server-side aggregation.
3. **Actionable errors, no silent no-ops.** A silent no-op is the worst failure mode for an agent.
4. **Missing capability / CRUD symmetry.** A `create_*` with no `delete_*`. A missing arg. An unexposed Figma API.
5. **Semantic over low-level identifiers.** Names the agent can reason about, not opaque handles.
6. **Round-trip fidelity.** What you create reads back losslessly.
7. **Reliability / drift guards.** Fail loudly on mismatch.
8. **Least-surprise defaults.** Right behaviour without incantations.

**Skill structure** (progressive disclosure). `SKILL.md` holds the two flows, the formats and this
litmus. `references/high-value-proposals.md` holds the full taxonomy and the worked project
examples. The agent loads that file only when it composes a proposal.

#### 6.4 Skill — `figma-reviewer`

Serves intents 13 and 16.

This skill reviews a design (the artifact) against quality dimensions. It reports the findings in
a standardized format. It is distinct from `figma-feedback`, which reviews the tool. The
`figma-reviewer` agent (§6.5) consumes it. `figma-designer` also consumes it, as a self-review
gate before it calls a build done. The skill reads through `inspect`, `get_node` and `export`.
That is the read-back discipline of §6.1.

**Dimensions:**

1. **Design-system adherence.** This dimension is context-aware. It applies only when the file has
   a design system (see the §6.1 guard). It covers hardcoded values that should be tokens, text
   off a style, duplicated elements that should be components, and detached instances.
2. **Consistency.** This dimension covers off-scale spacing and padding, inconsistent radius, type
   off the ramp, and misaligned or off-grid elements. The reviewer measures them against the
   file's own detected system, and never against a shipped baseline scale. When the user's
   `figma-bridge-prefs` is installed, the reviewer measures against its scale.
3. **Accessibility.** This dimension covers text contrast, min text size, touch-target size, and
   meaning conveyed by colour alone. The reviewer checks them against the accessibility thresholds
   in the user's `figma-bridge-prefs`. WCAG AA is the shipped template default. With no prefs the
   dimension is unchecked.
4. **Layout & structure hygiene.** This dimension covers absolute positioning where auto-layout
   fits, default names ("Frame 42"), pile-ups at [0,0], missing constraints, redundant nesting,
   and orphan or hidden nodes.
5. **Fidelity to intent.** The design matches the request. Nothing is missing or extra.
6. **Naming & context legibility.** This dimension covers meaningful, non-default node names, and
   well-formed `context` notes. Those names are the naming floor. The `/` taxonomy is a
   `figma-bridge-prefs` house preference.

**Output format** (per finding):

```
[blocker | warning | nit] <dimension> — <node name / id>
  Issue: <what's wrong>
  Fix:   <concrete suggestion>
```

The report also carries a top-line verdict and counts per severity.

**Flow: report, then offer to fix.** The reviewer reports first, and it never auto-mutates. After
the report it offers to apply the fixes. On the user's approval it edits the design, and it reuses
the `figma-design` mechanics. A finding that is actually a tool limitation, and not a design flaw,
routes to `figma-feedback` (§6.3) instead of a fix.

**Structure:** `SKILL.md` (dimensions, output format, flow) → `references/checks.md`. The agent
loads `checks.md` when it reviews. `checks.md` ships only the hard floor, which is verification
discipline and destructive-op safety. It also ships internal-consistency checks. Those ask whether
the file uses its own detected tokens, scale and ramp consistently. It also ships the
accessibility how-to: the contrast-ratio formula and interactive-node detection. The concrete
standards are a user preference. Those are the house scale, the token set, the type ramp, the
naming rules, and the accessibility thresholds (WCAG/contrast/touch-target/text-size).
`figma-bridge-prefs/references/review-standards.md` supplies them when installed (principle 14). See
[[figma-bridge/docs/specs/customization|customization.md]].

#### 6.5 Agent — `figma-reviewer`

Serves intents 9 and 16.

A dedicated subagent that consumes the `figma-reviewer` skill (§6.4). It matches the delegate
model. It keeps a review's heavy read output out of the main context. Loop: read the target
(`inspect`/`get_node`/`export`) → check each dimension → report the findings → offer to fix → on
approval apply edits. The report uses the standardized format. A tool gap routes to
`figma-feedback` instead. Frontmatter omits `tools:`, so the subagent inherits all session tools
(§6.2). Inheriting keeps the read and edit tools, `record_feedback`, `Skill` and `Read`. The
subagent therefore loads the user's `figma-bridge-prefs` overlay as its first step, when present.
It then reads that overlay's `review-standards.md` (per
[[figma-bridge/docs/specs/customization|customization.md]] §7). Frontmatter also sets `model:`
(sonnet, and opus for large or complex reviews). `figma-designer` also runs it as its self-review
gate.

#### 6.6 Skill — `figma-connection`

Serves intent 17.

Main-agent guidance on how to diagnose and recover the connection. The symptoms are a stale or
mismatched server or Figma plugin, a failed handshake, and a Figma payload that needs refreshing
(§5.1). Unlike the three build-loop skills (§6.1/§6.3/§6.4), this skill is not part of the design
loop. The main agent runs it when a call cannot reach Figma, or when the version handshake reports
a mismatch. This skill wraps the connection mechanism and the handshake mechanism. §8 owns both
(app-semver major.minor per principle 2). This skill is the layer over §8 that says when and how to react.
It reads the presence block only for what it diagnoses: which files are addressable, and
which just went offline. The block's drain mechanics (`pending_edits` / `pending_edits_state`) are
design-loop tool usage, and `figma-design` (§6.1) holds them. **Structure:** `SKILL.md` (symptoms
→ diagnosis → recovery) → `references/` as needed.

#### 6.7 Skill — `figma-setup` (Figma plugin setup + customization layer)

Serves intents 10 and 18.

A shipped helper with two responsibilities:

1. **Materialise the Figma plugin payload.** Copy the packaged `figma-plugin/` files to
   `~/.figma-agent-bridge/`. Then tell the user the exact manifest path to import into Figma
   (§5.1). On an upgrade `figma-setup` overwrites the same paths, so no re-import is needed.
2. **Author and update the user's `figma-bridge-prefs` overlay** (below).

**The overlay.** `figma-bridge-prefs` is the user-authored preference skill, and it is NOT
shipped. It holds taste, concrete values (tokens, spacing scale, type ramp, naming), and any
stricter-than-basic standard. It overrides the shipped skills' basic floor upward (principle 14).
`figma-setup` instantiates it on explicit opt-in from a shipped, inert template
(`references/figma-bridge-prefs-template/`). That template's skill file ships as `SKILL.md.tmpl`,
and `figma-setup` renames it to `SKILL.md` on copy. `figma-setup` owns its later updates.
[[figma-bridge/docs/specs/customization|customization.md]] owns the whole layer, and it is that
layer's SSOT. The layer is the partition, the load path, and the hard floor the reviewer checks.
This section only catalogs the layer.

### 7. Feedback

Serves intents 14 and 15. [[figma-bridge/docs/specs/feedback-system|feedback-system.md]] owns the mechanism.

[[figma-bridge/docs/specs/feedback-system|feedback-system.md]] owns the feedback mechanism. That
mechanism holds neutral meta-tools. `record_feedback` captures an item. `list_feedback`,
`send_feedback`, `discard_feedback`, `github_auth_start` and `github_auth_poll` review, file and
remove the items. These meta-tools have their own `feedback` group. The mechanism also holds a
one-Markdown-file-per-item store, where one category is one directory and one standing GitHub
issue. The mechanism also holds an agent-driven send flow. When a unit of work recorded new
friction, the top-level agent runs a fast three-way gate with the user. The choices are Report,
Defer and Discard. On Report the agent files every recorded item as a comment on its category's
standing issue. The agent files either anonymously or under the user's own GitHub account. The
anonymous path uses a CloudFlare Worker, which holds a shared bot token. The logged-in
path uses a token the user authorizes once, in the browser. On the public repo any authenticated
user can comment. Defer keeps the backlog. Discard removes it unsent. The user gate is that
choice. Nothing leaves the machine until the user picks Report.

The Claude Code plugin's package holds that mechanism, and it adds the plugin-layer pieces:

> **Note:** the Figma plugin holds no Feedback UI. The panel is the agent status monitor
> ([[figma-bridge/docs/specs/status-monitor|status-monitor.md]]). The send flow is agent-driven,
> and it is the end-of-work review.
> [[figma-bridge/docs/specs/feedback-system|feedback-system.md]] owns it in full.
> `record_feedback` (the capture path) is unchanged.

- `record_feedback` and the send-flow meta-tools ship inside the MCP server. There is no
  figma-plugin feedback surface. The Claude Code plugin install bundles them all.
- The production Worker URL is a build-time constant. The packaged server bundle holds it, so
  the endpoint needs no user config. A from-source run reads the URL from the environment.
  Feedback is off when the environment does not set it. No client credential accompanies the URL.
  A distributed artifact cannot safely embed a shared secret, and such a secret is extractable.
  The Worker is therefore openly reachable, and it protects itself with per-IP rate limiting
  ([[figma-bridge/docs/specs/feedback-system|feedback-system.md]]).
- **`figma-feedback` skill (§6.3).** This is the plugin-layer guidance on when and how to report,
  with the bug format and the proposal format. `figma-designer` uses it automatically, and the
  main agent uses it manually. It folds in what would otherwise be a separate feedback agent. It
  is part of the packaging layer, not part of the feedback mechanism itself.

Local Markdown capture is always available. Filing to GitHub has two paths. The anonymous path
uses the Worker, and the bundle holds its URL. The logged-in path goes direct to GitHub with the user's own token, and it uses no
Worker. Neither path puts a shared credential on the client.

### 8. Connection lifecycle

Serves intents 1, 17 and 19.

Connection plumbing is why a user only opens the Figma plugin and talks after install (see
[[figma-bridge/docs/specs/overview|overview.md]] → Connection lifecycle):

- The Figma plugin auto-connects on launch and rejoins its own channel, so a reload is
  deterministic. The channel is bound to the file's `fileKey`. These are per-file channels. See
  overview *Connection lifecycle* and version-handshake.md.
- The MCP server auto-starts a shared relay when none is running. That relay is a detached
  singleton on `:18080`, and it outlives any single session. Many Figma files and many Claude Code
  sessions therefore all pair through the one relay. Each Figma plugin has its own channel.
  `packages/relay` is multi-channel: `channels: Map<channel, Set<client>>`. The agent
  chooses the target file and channel explicitly. It calls `connect` by `fileKey`, and the server
  resolves `fileKey`→channel. The server never auto-guesses the channel (principle 3).

**Dual-mode server.** The server and the relay ship in the same artifact. With `--relay` the
entrypoint runs the relay. Without `--relay` the entrypoint runs the MCP stdio server. To start
the detached, shared relay, the server runs its own entrypoint again with `--relay` under `bun`.
That is the same code path when the entrypoint is the packaged bundle, and when it is the repo
source. There is one artifact. There is no separate relay to bootstrap. The multi-file and
multi-session shared-relay model stays.

**Version / connection diagnosis: decoupled.**
[[figma-bridge/docs/specs/version-handshake|version-handshake.md]] owns the version handshake
(app-semver, major.minor per principle 2). The packaging layer does not restate its mechanism.
The Claude Code plugin's only version touch-point is a diagnosis and response skill,
`figma-connection` (§6.6). When the handshake reports a mismatch, or when a connection is off,
the skill guides the user through the fix. One fix is to update the Claude Code plugin and to run
`figma-setup` again. That run replaces the Figma payload's contents at its stable path (§5.1),
with no re-import. The other fix is to diagnose a stale server.

### 9. Testing — remote-VM clean room

Serves intents 1, 4 and 5, and [[figma-bridge/docs/specs/dev-ops|dev-ops.md]] intents 8 and 9.

The claim under test is _"a developer who installs the plugin and has `bun` succeeds."_ Prove it
on a fresh remote VM with `bun` installed but no other dev tools. The gate is an install
validation. Install from a clean state. Then validate that the MCP server connects. That is what
proves a release actually works.

This section owns what the gate validates.
[[figma-bridge/docs/specs/dev-ops|dev-ops.md]] §4.2 owns where the validation runs, and what it
installs from. That spec runs the validation in two forms. The first form installs from a locally
packed tarball before publication. The second form installs from the published package after
publication. The list below is written for the published form. On the tarball form validation 1's
entry-resolution check does not apply, because nothing is on the registry yet. Every other
validation holds on both.

1. Install the Claude Code plugin from the marketplace (`/plugin marketplace add` +
   `/plugin install`) against the published package. Start from the Claude Code plugin's cache,
   with no prior copy of it.
2. Validate that Claude Code resolved the npm-sourced entry. Validate that
   `${CLAUDE_PLUGIN_ROOT}/bin/server.js` exists in the per-version cache copy. Validate that the
   MCP server connects when it starts with `bun`.
3. Validate that the package installed inert. It declares no dependencies and no install scripts,
   so no post-copy dependency-install step ran.
4. Validate that the skills and the agents load. Validate that a headless-mock tool round-trip
   succeeds. The server starts and the tools respond. This is not a live design test. Real skill and
   agent behaviour in Figma still needs live-verify, per the plugin-side rule. The VM clean-room
   proves install, not design quality.
5. Validate that `figma-setup` materialises `~/.figma-agent-bridge/figma-plugin/` (§5.1).
   Validate that it holds a manifest and both `dist/` files at the paths `figma-setup` reports.
6. Validate that `record_feedback` writes a well-formed Markdown item to the store.

The feedback harness is headless-testable in CI. That covers the schema validation and the sink
routing. The package build is headless-testable too. That covers the server bundle and the Figma
payload assembly.

## Acceptance criteria

Run each command from the repository root.

- [ ] `jq -r '.plugins | length' .claude-plugin/marketplace.json` prints `1`, and `jq -r '.plugins[0].source.source' .claude-plugin/marketplace.json` prints `npm` (intent 3).
- [ ] `jq -r '.plugins[0].source.version' .claude-plugin/marketplace.json | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'` exits 0 (intent 3).
- [ ] `jq -e '(.dependencies // .optionalDependencies // .scripts) == null' plugin/package.json` exits 0, and `ls plugin | grep -i lock` prints nothing (intent 5).
- [ ] `jq -r '.bin["figma-agent-bridge"]' plugin/package.json` prints `bin/server.js` (intent 4).
- [ ] `ls plugin/skills | wc -l` prints `5`, `ls plugin/agents | wc -l` prints `2`, and `test ! -e plugin/commands` exits 0 (intent 4).
- [ ] `jq -r '.mcpServers["figma-agent-bridge"].command' plugin/.mcp.json` prints `bun` (intents 2 and 19).
- [ ] `jq -r '.hooks.PreToolUse | length' plugin/hooks/hooks.json` prints `1`, and its matcher is `mcp__(figma-bridge|plugin_figma-agent-bridge_figma-agent-bridge)__.*` (intent 6).
- [ ] `jq -r '.hooks.SessionEnd[0].hooks[0].command' plugin/hooks/hooks.json` names `hooks/session-end` (intent 7).
- [ ] `grep -l '^tools:' plugin/agents/*.md` prints nothing (intent 9).
- [ ] `test -f plugin/skills/figma-setup/references/figma-bridge-prefs-template/SKILL.md.tmpl && test ! -e plugin/skills/figma-setup/references/figma-bridge-prefs-template/SKILL.md` exits 0 (intent 18).
- [ ] `bun run build && bash scripts/assert-install.sh` exits 0 (intents 4 and 5, §9).
- [ ] After a `figma-setup` run, `test -d ~/.figma-agent-bridge/figma-plugin && test ! -L ~/.figma-agent-bridge/figma-plugin && test -f ~/.figma-agent-bridge/figma-plugin/manifest.json` exits 0 (intent 10).

## Open questions

- **One-click install.** Claude Code has no official one-click install scheme. Revisit the install
  steps if Claude Code adds one.
