---
title: Dev-Ops Workflow
created: 2026-07-10T16:00:00+08:00
tags:
  - figma-bridge
  - spec
  - dev-ops
  - distribution
  - release
type: spec
related:
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/specs/claude-plugin]]"
  - "[[figma-bridge/docs/specs/version-handshake]]"
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/live-verification]]"
  - "[[figma-bridge/docs/deferred-capabilities]]"
---

# Dev-Ops Workflow

## Requirements

### Purpose
This spec is the source of truth for how a change becomes a published, version-locked release of
the user-facing products, and for the gates that the change passes on the way. It covers the
distribution model, the versioning, the verify gates, the release pipeline and the git model. It
does not cover the creative inner loop (idea, brainstorm, spec, plan, implement) or the runtime
observability of end-user installs.

### Intent
1. Day-to-day work must progress with no cloud round-trip: the verify gate and a local install of
   all three products must run on the developer's machine.
2. Every route must run the server under the user's own Bun, the same runtime as development and
   test. A route that needs no toolchain is a non-goal.
3. The project must offer exactly three user install routes: R1 Claude Code plugin (the primary
   route), R2 from source and R3 standalone MCP server. R1 is the only route that carries the
   skills, the agents and the hooks, and no doc presents R3 as equal to R1.
4. The fig-plugin must reach Figma only by manifest import in the Figma desktop app, with exactly
   one Figma-leg option on each route. An organization-private publish and a Figma Community
   publish are not offered.
5. The local install script must report each live MCP server process that is older than the
   bundle that it wrote, and it must never stop a process.
6. In a dev checkout, the prefs instance must link to the shipped template, so that an edit of the
   template is tested live. The link tool must never overwrite a copy that differs from the
   template.
7. A change must be green only when the headless gate passes: lint, type-check and the test suite,
   run through the project toolchain. Cloud CI must run the gate on each push and each pull
   request to the shared branches.
8. The packed-tarball install assertion must gate each change and each release, from a clean
   state, before the release publishes.
9. After each release, the operator must check the published package in a real Claude Code host.
   When that check fails, the operator must withdraw the version and repair forward with a new
   patch release.
10. A change to the Figma plugin must pass a live check against real Figma before it is green.
11. `main` must be the default branch and the release branch. Only three writers change it: the
    merge of a release pull request, the release commit and tag of the pipeline, and the hotfix
    commit of the owner.
12. The release pull request must merge with a true merge commit, never a squash or a rebase.
    After each release, the pipeline must merge `main` back into `dev`.
13. The owner may commit an urgent fix directly to `main` and release it by manual dispatch. That
    fix must then be released promptly, and its back-merge into `dev` must be finished.
14. The git history must show what happened, so that a reader can tell a release, a merge and an
    ordinary change apart in the log.
15. A release must be one version across all products: each version field must always equal the
    version-of-record in the root manifest.
16. The version of an ordinary release must come from the label of the release pull request:
    `release:patch` when the release breaks nothing, `release:minor` when it breaks
    compatibility, and `release:major` only to mark a milestone.
17. An install must resolve the exact version that the marketplace entry on `main` names, and that
    entry must move only when a release commit stamps it.
18. A release must start only on the merge of a release pull request or on a manual dispatch with
    an explicit version. Nothing is versioned, built or published by hand.
19. A failure of the release pipeline must leave a valid state that a re-run or a manual dispatch
    can finish. Git must never record a release that the registry does not hold.
20. A release must publish exactly two artifacts: the plugin package to npm and the fig-plugin
    archive to the GitHub release. The repository must hold no built output.

### Mandated mechanism
- **MM1.** Only CI bumps the versions. No commit on any branch moves a version field in
  `package.json`, `plugin/package.json`, `plugin/.claude-plugin/plugin.json` or
  `.claude-plugin/marketplace.json`, except the release commit of the pipeline. A test may change
  a version field in the working tree. The change stays uncommitted, and the test reverts it when
  it ends — serves intents 15 and 16.

## Design

The governing documents of this spec:

- `docs/principles.md` (principle 2 wire-compat, principles 4-13 surface obligations).
- `docs/specs/claude-plugin.md` (the Claude Code plugin's package: what it holds and how it is
  delivered).
- `docs/specs/version-handshake.md` (major.minor compatibility).
- `docs/live-verification.md` (the live-plugin gate).
- `docs/specs/overview.md` (connection lifecycle).
- `docs/deferred-capabilities.md` (public Figma Community distribution).

### 1. The hybrid model

Serves intent 1.

Development is local-first. GitHub is the integration and release hub, and a release publishes
outward from it.

- **Local-first day-to-day.** Work happens in isolated worktrees. Merges land on the integration
  branch, made locally and pushed, or by pull request. The verify gate runs on the developer's
  machine. Progress needs no cloud round-trip.
- **GitHub as the hub.** The repository is published. It carries the marketplace a user adds. A
  merge of the release pull request cuts the release, and that merge is the ordinary path (§5). The
  release publishes the built artifacts to where each is consumed. The Claude Code plugin's package
  goes to npm, and the fig-plugin archive goes to the release itself (§7). The verify gate runs in
  cloud CI on every push and pull request to the shared branches. What protects a release is that
  the release pipeline runs the gate again, on the merged result, before it publishes (§7).

### 2. Artifacts & topology

Serves intents 3 and 15.

Three user-facing products and one ops-deployed service are built from one repository. All of them
carry the same version (§6).

| Product                                    | Contents                                                                                     | Runtime    |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- | ---------- |
| **Agent-side package**                     | skills + agents + hooks + the MCP configuration + the server bundle + the fig-plugin payload | —          |
| **fig-plugin**                             | the Figma plugin                                                                             | Figma      |
| **server + relay**                         | a Bun program; the server owns the relay's lifecycle                                         | Bun        |
| **feedback worker** _(not user-installed)_ | edge worker                                                                                  | Cloudflare |

The **agent-side package** is the Claude Code plugin's package. The Claude Code host installs it. It
wraps the server + relay, and it carries the knowledge layer with it: the skills, the agents and the
hooks. That is why the Claude Code plugin's route is the primary one (§3.2).

The Claude Code plugin's package is also the **fig-plugin's delivery vehicle**. It carries the built
fig-plugin payload. The `figma-setup` skill materialises that payload at a stable, user-owned path
for import into Figma. `docs/specs/claude-plugin.md` specifies in full what the package holds, how a
host resolves and copies it, and where the payload lands. This spec covers the distribution,
versioning and release view of the same package.

The server owns the relay. The server keeps exactly one relay running. It starts a relay when
the port is free. It attaches to the existing relay otherwise. An install of "the server" therefore
yields a server and a relay. There is no separate relay install. The relay binds a loopback address
by default. The bind host is configurable for development. Inside the Claude Desktop app the bind
host must remain loopback. The app starts processes of its own. It refuses a connection from one of
them to a private-range LAN address. Loopback is unrestricted.

```mermaid
flowchart LR
  subgraph AgentHost["Agent host"]
    CC["Claude Code plugin package<br/>(skills · agents · hooks · MCP config<br/>· server bundle · fig-plugin payload)"]
    SRV["MCP server"]
    RLY["Relay (loopback)"]
    CC -- launches --> SRV
    SRV -- spawns / attaches --> RLY
  end
  subgraph FigmaApp["Figma"]
    FP["fig-plugin"]
  end
  CC -. materialises .-> FP
  RLY <-- WebSocket --> FP
  SRV -. feedback .-> WK["Cloudflare Worker<br/>(ops-deployed)"]
```

### 3. Distribution & install routes

Serves intents 2, 3 and 4.

#### 3.1 One runtime (Bun) on every route

Serves intent 2.

The server + relay run on Bun. Bun is the same runtime used in development and testing. There is
therefore no dev/prod runtime divergence, and the test suite exercises the shipped runtime. Every
route runs the server under the user's own Bun. Only how the server's code reaches that runtime
differs (§3.2):

- **R1 · Claude Code plugin.** The server arrives inside the published package as a deps-inlined Bun
  JS bundle. The release builds that bundle, and `bun` runs it.
- **R2 · Manual / from source.** The server runs from source.
- **R3 · Standalone MCP server.** The published package's `bin` entry runs under Bun's own package
  runner (`bunx`). The release builds the bundle `--target=bun`, so a Node-based runner cannot run
  it.

Bun is therefore a prerequisite of every route. Bun must be on the PATH before the agent host starts
(§3.9). The trade-off is deliberate: there is no toolchain-free route, so a user who will not
install a runtime cannot run the product. One runtime everywhere is the boundary the project
chooses. That boundary keeps one shipped server on every route, and the same test suite exercises
that server.

On every route the server owns a loopback-bound relay (§2).

#### 3.2 Install routes at a glance

Serves intents 3 and 4.

No single artifact is self-sufficient. Every working install needs three legs: the fig-plugin in
Figma, the server + relay on the machine, and the agent-side package in the agent host. A **route**
is how the agent side and the server arrive. The **Figma leg** is cross-cutting, and §3.8 enumerates
it separately. Every route takes exactly one Figma-leg option, and all three legs carry the same
version (§6).

Figma desktop is a prerequisite of every route. The fig-plugin reaches Figma by manifest import
(§3.8). Manifest import exists only in the Figma desktop app. Figma in the browser cannot import a
manifest. The per-route column below therefore lists toolchain prerequisites only. Figma desktop is
assumed on all of them, and any per-route list reproduced elsewhere must carry it.

| Route                                   | Who it is for                                                                | What they install                                                                              | How the server arrives                                                          | Toolchain prerequisites                                    | Figma leg |
| --------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------ | --------- |
| **R1 · Claude Code plugin** _(primary)_ | anyone driving Figma from Claude Code — CLI or the desktop app's Code surface | the marketplace plugin: server bundle + 5 skills + 2 agents + 5 hooks + the fig-plugin payload | inside the published package, as a Bun JS bundle launched with the user's `bun` | Bun (before the host starts), npm (install time only), git | **F1**    |
| **R2 · Manual / from source**           | contributors working on the project itself                                   | a clone of the repository                                                                     | run from source under Bun                                                       | Bun, git                                                   | **F3**    |
| **R3 · Standalone MCP server**          | an MCP client that is not Claude Code, or a hand-wired Claude Code entry      | the server alone — **the raw tool surface**                                                   | the published package's `bin` entry, launched by Bun's package runner           | Bun (it provides the package runner)                       | **F2**    |

Two further routes exist for development only (§3.6). They are not user routes. §3.7 enumerates what
the project deliberately does not offer, so the boundary is explicit.

#### 3.3 R1 · Claude Code plugin — the primary route

Serves intent 3.

**Audience.** Anyone driving Figma from Claude Code, on the CLI or on the desktop app's Code surface.

It delivers everything: the server bundle, the five skills, the two agents, the five hooks, and
the fig-plugin payload. One install puts every agent-side piece in place. It is also the only route
that carries the knowledge layer. That is what makes it primary.

**What to obtain: one artifact, nothing to download by hand.** R1 is the only route whose Figma leg
needs no separate download. The host downloads the Claude Code plugin's package, and the fig-plugin
payload rides inside it (**F1**, §3.8). The two legs still install separately. The host installs the
server leg. `figma-setup` and a Figma import install the Figma leg. The sequence below therefore
runs to the end, even though there is only one thing to download.

**Prerequisites.**

- **Bun.** The runtime that runs the server. The user must install Bun before opening the agent
  host. The user must reopen an already-running session afterwards. A session keeps the PATH it
  started with, so it will not see a freshly installed `bun` (§3.9).
- **npm.** Install time only. Claude Code runs npm once to download the published package. Claude
  Code never runs npm again, and npm is not a runtime dependency.
- **git.** The marketplace is git-sourced.
- **Figma desktop.** Universal to every route (§3.2), because the Figma leg is a manifest import.

**Steps** (the command form, entry surfaces b, c, and d below). Steps 1–4 are the server leg. Steps
5–7 are the Figma leg:

1. Install Bun. Then reopen the agent host. A session keeps the PATH it started with.
2. Add the marketplace: `/plugin marketplace add yleilu/figma-agent-bridge`
3. Install the Claude Code plugin: `/plugin install figma-agent-bridge@figma-agent-bridge`
4. Reload or restart the host, so that it starts the MCP server.
5. Ask the agent to run the `figma-setup` skill. It materialises the fig-plugin payload. It reports
   the one path to import.
6. Import that path into Figma (**F1**, §3.8, procedure in §3.8.1).
7. Open the Figma plugin from a Figma design file. It connects on its own (§3.8.1).

The Claude Code plugin's own name is `figma-agent-bridge`, which is what step 3's slug uses. But the
host lists it under its display name, **Figma Bridge** (branding.md). Anywhere the user reads a list
rather than types a slug, Figma Bridge is the name. Those places are entry surface a below, the
host's installed-plugin list, and an uninstall prompt.

The Claude Code plugin ships no slash commands. Its surfaces are skills, agents, and hooks. The
user runs `figma-setup` by asking the agent for it, never as a `/figma-setup` command. The two slash
commands in steps 2–3 are the host's own plugin commands, not the Claude Code plugin's.

The install slug is `<plugin-name>@<marketplace-name>`. Both names derive from this repository,
hence the repeat. The packaging mechanism is the marketplace source, the npm-sourced entry that pins
an exact version, the inert package, and the Claude Code plugin's per-version cache.
`docs/specs/claude-plugin.md` specifies that mechanism in §3 (marketplace and entry) and in §5
(package contents, npm source, inert constraint, and version lockstep). This route consumes the
mechanism and does not restate it.

**Four entry surfaces.** All four write the same state under `~/.claude/plugins/`. The choice is
only a matter of where the user already is:

|     | Surface                        | What the user does                                                                                                                       |
| --- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| a   | Desktop app — **Directory UI** | use the Directory's **add-a-repository** action, pointed at this repository — which syncs the marketplace only — then **install** the listed plugin from the resulting entry (see the note) |
| b   | Desktop app — **Code surface** | the two slash commands above                                                                                                              |
| c   | CLI — **in session**           | the same two slash commands                                                                                                               |
| d   | CLI — **shell**                | `claude plugin marketplace add yleilu/figma-agent-bridge`, then `claude plugin install figma-agent-bridge@figma-agent-bridge`             |

> The Directory flow is two steps. Adding the repository syncs the marketplace. The user
> installs the Claude Code plugin separately afterwards, from the listing. Adding the repository on
> its own installs nothing. A user who stops there concludes the install failed, so both steps belong
> wherever this surface is documented. The two-step structure is the load-bearing fact. The dialog's
> control labels and the exact input format it accepts belong to the host's UI, not to this spec.
> They must be read from the surface rather than reproduced from here.

**Checking it worked.** Two checks, one per leg. A Claude Code plugin that reports itself installed
proves neither:

1. **The server leg.** The MCP server appears in the host's MCP listing, and its tools are
   namespaced `mcp__plugin_figma-agent-bridge_figma-agent-bridge__*`. A successful install says only
   that files were copied. The listing is what proves that the host started the server and that the
   server answered. If the tools on offer are `mcp__figma-bridge__*` instead, they belong to a
   hand-registered entry (R2/R3), not to the Claude Code plugin. That distinction is worth making
   before a stale hand-registration is mistaken for a working R1.
2. **The Figma leg.** The Figma plugin connects on its own when the user opens it in a Figma design
   file (§3.8.1).

**Upgrading.** An upgrade re-runs the install's two steps. It adds a host reload and a payload
refresh, in this order:

1. Refresh the marketplace. The entry is git-sourced, so a stale local copy still names the old
   package version and would resolve it again.
2. Update the Claude Code plugin. The update resolves the newly pinned package version into its own
   cache directory. The version is the cache key (`docs/specs/claude-plugin.md` §5).
3. Reload or restart the host, so that it starts the new server.
4. Ask the agent to re-run `figma-setup`. This is what replaces the Figma payload's contents at the
   stable path. Nothing refreshes those contents automatically.
5. No Figma re-import. The import path is unchanged (**F1**, §3.8).

Skipping step 4 leaves the Figma leg on the old build. The connect-time handshake then refuses that
build (§6.2). The refusal is loud, and the sequence above avoids the failure entirely.

**Removing it.** One install artifact, but state in three places: the agent host, Figma, and the
filesystem. A clean teardown is therefore three steps:

1. Uninstall the Claude Code plugin. Then remove the marketplace entry. The user does both through
   the host's own surfaces, the inverse of steps 2–3. Order matters only in one way:
   removing the marketplace alone leaves the Claude Code plugin installed and merely orphans its
   source.
2. Remove **Agent Bridge** from Figma's list of plugins in development (§3.8.1). Nothing on the
   agent side reaches into Figma to do this.
3. Remove the materialised fig-plugin payload directory. `figma-setup` writes it at a user-owned
   path. That path is deliberately outside the Claude Code plugin's version-keyed install directory,
   so uninstalling the Claude Code plugin does not reclaim the directory.
   `docs/specs/claude-plugin.md` §5.1 names the location.

#### 3.4 R2 · Manual / from source

Serves intent 3.

**Audience.** Contributors: anyone working on the project itself.

**What to obtain: one clone, two legs built out of it.** Nothing is downloaded from a release. The
clone supplies both legs, but they are still two installs. The server leg is a configuration entry
registered with the agent host. The Figma leg is a build output imported into Figma. The Figma leg
does not exist in a bare clone. Its build output is not committed. The build step is therefore not
optional.

**Prerequisites.** Bun and git. Figma desktop, as on every route (§3.2).

**Steps.** Steps 1–4 are the server leg. Steps 5–6 are the Figma leg:

1. Clone the repository.
2. Install dependencies. This is the workspace install in the repository README's Quickstart. That
   Quickstart holds the commands for this step and the next.
3. Build the fig-plugin. Its build output is not committed, so a bare clone has nothing importable
   until this step runs.
4. Register the server with the agent host. Point the entry at the server package's entrypoint in
   the clone. That entrypoint is the same dual-mode entrypoint the release bundles
   (`docs/specs/claude-plugin.md` §8). Set the entry to run the entrypoint under `bun`. Use an
   absolute interpreter path and an absolute script path. A bare interpreter name or a relative
   script path resolves against an environment the host does not guarantee.
5. Dev-import the newly built fig-plugin, from the manifest in the clone (**F3**, §3.8, procedure in
   §3.8.1).
6. Open the Figma plugin from a Figma design file. It connects on its own (§3.8.1).

**Checking it worked.** The server appears in the MCP client's listing, under whatever name the
step-4 entry was registered as. This project's own dev registration uses `figma-bridge`, so on
Claude Code its tools read `mcp__figma-bridge__*`. That name is distinct from R1's
`mcp__plugin_figma-agent-bridge_figma-agent-bridge__*`. Then, as on every route, the Figma plugin
connects on its own when the user opens it in a Figma design file (§3.8.1).

**Removing it.** Remove the step-4 server entry from the agent host's MCP configuration. Remove
**Agent Bridge** from Figma's list of plugins in development (§3.8.1). Removing the clone without
the second step breaks the import rather than removing it. Figma keeps the registration and the
stored path, and that path now resolves to nothing (§3.8.1).

This route never touches the published package. Nothing is downloaded from a registry, and the
packaging model does not reach this route.

#### 3.5 R3 · Standalone MCP server

Serves intent 3.

**Audience.** An MCP client that is not Claude Code. R3 also serves a Claude Code user who wants to
register the server by hand instead of installing the Claude Code plugin.

The published package is `figma-agent-bridge`. It declares a `bin` entry that points at its server
bundle under that same name. A package runner can therefore start the server straight from the
registry, addressed by the package name alone. The release builds the bundle `--target=bun`, so the
runner must be Bun's (`bunx`). A Node-based runner cannot run it (§3.1).
`docs/specs/claude-plugin.md` §4b and §5 hold the package's own description of what it carries.

**What to obtain: two legs, one of them a real download.** The user does not download the server
leg. The package runner downloads the published package when it starts the server, so the server leg
arrives as a configuration entry. The Figma leg is a file the user downloads by hand. The two legs
must agree on version (§6.2, §6.3).

| #   | Artifact                                   | Leg    | How it arrives                                                                                     |
| --- | ------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------- |
| 1   | the published package `figma-agent-bridge`, via its `bin` entry | server | fetched by **Bun's** package runner at a pinned exact version — `bunx figma-agent-bridge@<version>`; nothing to download by hand |
| 2   | the fig-plugin archive, `figma-plugin.zip` | Figma  | downloaded from the GitHub release at `github.com/yleilu/figma-agent-bridge`, **at the same version pinned in the entry** — a single file, no per-platform choice |

**Prerequisites.** Bun, which supplies both the runtime and the package runner. Figma desktop, as on
every route (§3.2).

**Steps.** Steps 1–2 are the server leg. Steps 3–6 are the Figma leg:

1. Point the MCP client's server configuration at the package's `bin` entry, run under Bun's
   package runner. Pin an exact version: command `bunx`, arguments
   `["figma-agent-bridge@<version>"]`. The version-lockstep guarantee is per-version (§6.3).
2. Restart the MCP client, so that it starts the newly configured server.
3. Download `figma-plugin.zip` from that repository's GitHub release, at that same version.
4. Unzip it into a directory you own and intend to keep. Figma stores the path (**F2**, §3.8.1).
5. Import the `manifest.json` at the root of what you unzipped (**F2**, §3.8.1).
6. Open the Figma plugin from a Figma design file. It connects on its own (§3.8.1).

**Checking it worked.** The server appears in the MCP client's listing, under the name the step-1
entry was registered as. The Figma plugin connects on its own when the user opens it in a Figma
design file (§3.8.1).

**Removing it.** Remove the step-1 server entry from the MCP client's configuration. Remove **Agent
Bridge** from Figma's list of plugins in development (§3.8.1). Remove the directory you unzipped
`figma-plugin.zip` into. There is nothing else to undo on the server leg. The runner downloaded the
package, and the user never placed it.

**What it does not deliver.** The raw tool surface arrives with no skills, agents, or hooks. This
spec documents it as such, and does not present it as equivalent to R1 (§3.9).

#### 3.6 Development-only routes

Serves intents 5 and 6.

Not user-facing. They are named so they are not mistaken for install routes:

- **R4 · Local-path marketplace.** Add the working tree itself as a marketplace. Then install the
  Claude Code plugin from it. This is the inner loop for testing packaging changes without
  publishing.
- **R5 · Skills-directory plugin.** A Claude Code plugin scaffolded into the user's own skills
  directory, which auto-loads. Useful for authoring, not for distribution.

**The install guard.** R4's script (`scripts/install-local.sh`) writes a fresh bundle and restarts
nothing. A server process that started before the write therefore keeps serving the code it loaded.
The protocol cannot see that process, because only CI moves the version and every dev build stamps
the same one. A stale process of that kind can change the result of a QA run. The script therefore ends by listing every live MCP server process older than the bundle it
just wrote. It lists both families: an installed `bin/server.js` bundle and a
`bun run packages/server` tree-runner. It reports PIDs, start times, and a one-line `kill` remedy.
The script only reports. A second server may be deliberate, and a build script that killed processes
it did not start would be worse than the trap it prevents. The script is the complement of the build
fingerprint ([[figma-bridge/docs/specs/version-handshake|version-handshake.md]], I62), which catches
a stale BUNDLE and is silent for a tree-runner by design.

The dev prefs instance is a symlink ([[figma-bridge/docs/specs/customization|customization.md]]
§6 "Dev mode"). The checkout's `.claude/skills/figma-bridge-prefs/` is a real directory. It holds
two entry-level symlinks onto the shipped template:

```
SKILL.md   -> ../../../plugin/skills/figma-setup/references/figma-bridge-prefs-template/SKILL.md.tmpl
references -> ../../../plugin/skills/figma-setup/references/figma-bridge-prefs-template/references
```

Editing the template is testing it live, and users always install the latest example. The whole
directory cannot be one symlink. The template deliberately ships `SKILL.md.tmpl`, never `SKILL.md`,
so it can never be globbed as a live skill. `figma-setup` refuses to copy or update over a symlinked
instance (its dev-checkout guard).

`install:local --dev` owns the links (`scripts/dev-prefs-link.ts`). It creates or repairs them.
It swaps a byte-identical copy to links. That compare ignores the `template_version:` line. The
stamp is the §9 marker for USER copies, and killing its drift class is the point. It also removes a
user-scope duplicate that would SHADOW the project links. It never touches a divergent copy, in
either scope. The guard names the differing files and the remedy: fold the wanted changes into the
template, then re-run. Plain `install:local` keeps its user-shaped behavior. It reports instead why
a dev checkout should not take the figma-setup prefs path.

#### 3.7 Not offered

Serves intents 3 and 4.

Enumerated so the boundary is explicit:

- **Curated host directory listing.** The host's own directory of plugins is a discovery surface,
  reached by submission and review. Distribution does not depend on it. The repository route (R1)
  works without any listing, so listing is a discoverability question, not an install mechanism.
- **Managed-fleet policy distribution.** An administrator can pre-approve marketplaces for an
  organization. The same mechanism can refuse the repository route to managed users. That is why
  this spec names it here, and does not pass over it in silence.

#### 3.8 The Figma leg

Serves intent 4.

The fig-plugin reaches Figma by manifest import on every route. Only the source of the manifest
differs. Manifest import exists only in the Figma desktop app. That is why Figma desktop is a
prerequisite of every route (§3.2). Each route takes exactly one of these options:

| Option | How the manifest arrives                                                                             | Used by      | Support         |
| ------ | ------------------------------------------------------------------------------------------------------ | ------------ | --------------- |
| **F1** | `figma-setup` materialises the payload the Claude Code plugin's package carries. It reports the path to import | **R1**       | supported       |
| **F2** | hand-import from the release's fig-plugin archive                                                      | **R3**       | supported       |
| **F3** | dev-import from a clone's build output                                                                 | **R2**       | supported       |
| **F4** | organization-private publish inside Figma                                                              | —            | **not offered** |
| **F5** | public Figma Community publish                                                                         | —            | **not offered** |

The procedure is identical on F1, F2, and F3. Only the manifest's origin differs, so §3.8.1 gives
the procedure once. The three options below say only where their manifest comes from.

- **F1.** `figma-setup` materialises the payload and reports the manifest path. The user imports
  that path once (§3.8.1). On an upgrade, a re-run of `figma-setup` replaces the payload's contents
  at that same stable path, so no re-import is needed. The user runs that refresh, and it does not
  happen on its own. §3.3 holds the upgrade sequence. `docs/specs/claude-plugin.md` specifies the
  payload's contents and its stable location in §5.1.
- **F2.** The release's fig-plugin archive is `figma-plugin.zip` (§7). Its root holds
  `manifest.json` and the `dist/` folder directly. There is no wrapping folder, so unzipping it
  yields the importable pair immediately. The user unzips it somewhere stable. The user then imports
  the `manifest.json` from there (§3.8.1). That directory then becomes load-bearing. Figma stores
  the path it imported from, so moving or removing the folder later breaks the import. The repair is
  a re-import from the new location. An upgrade is a re-download and an overwrite of the same
  directory, with no re-import.
- **F3.** The manifest is in the clone, alongside the `dist/` its build writes, and the user imports
  it from there (§3.8.1). Because the build output is not committed, the import has nothing to
  resolve until the fig-plugin is built (§3.4). The clone's location is load-bearing for the same
  reason F2's unzipped directory is.
- **F4, not offered.** An organization-private publish reaches only members of that organization,
  and requires an organization plan.
- **F5, not offered.** The Figma plugin reads file identity through a private Figma API. Figma
  permits that API for privately distributed plugins, but Community distribution does not allow it.
  See `docs/deferred-capabilities.md` (Distribution & publishing) for the path that would keep the
  file-key contract while self-generating its value.

##### 3.8.1 Importing the fig-plugin

Serves intent 4.

The import is the same on F1, F2, and F3. Only the manifest's location differs, and that is the one
thing each option supplies. The procedure:

1. Open the Figma desktop app. The browser client cannot import a manifest. That is why Figma
   desktop is a prerequisite of every route (§3.2).
2. Go to `Plugins → Development → Import plugin from manifest…`.
3. Select the `manifest.json`. That is the path `figma-setup` reported (F1), the one at the root of
   the unzipped archive (F2), or the one in the clone (F3).
4. The Figma plugin now appears under `Plugins → Development`, listed by its manifest name, **Agent
   Bridge**.
5. Open it from a Figma design file.

Three facts decide whether that sequence appears to work:

- It appears only in a Figma design file. The manifest declares `editorType: ["figma"]`, so the
  entry is simply absent in FigJam, Slides, and Dev Mode. A user who looks in the wrong editor sees
  nothing and concludes the import failed. The editor is therefore worth naming wherever step 5 is
  documented, not left implicit.
- Opening it is the whole of running it. The Figma plugin auto-connects. There is no Connect
  button, and no channel id to copy from the agent side. The user opens it in a design file, it
  connects on its own, and that checks the Figma leg. That is why every route's check ends here.
- The manifest and its `dist/` must stay together. The manifest names `dist/code.js` and
  `dist/ui.html` relative to itself. Figma stores the path it imported from, and re-reads those
  files on every run. Keeping the pair intact and the folder in place is therefore what makes an
  in-place upgrade work with no re-import. Those cases are F1's stable path and F2's re-download
  over the same directory. Moving or removing the folder breaks the import instead. The user repairs
  that by re-importing from the new location, never by reinstalling the server leg.

#### 3.9 Cross-cutting facts

Serves intent 3.

- The desktop app and the CLI share one state for plugins. An install on one appears on the other,
  which is why R1's four entry surfaces (§3.3) are interchangeable.
- On the desktop app the Code surface is the supported one. On its chat surfaces the skills load,
  but the Claude Code plugin's MCP tools are not guaranteed to be bridged. That leaves an agent
  holding knowledge it cannot act on.
- Bun must be present before the agent host starts, or the host cannot start the server. A session
  keeps the PATH it started with.
- The relay listens on loopback, port `18080`, and the fig-plugin dials that port. Loopback never
  leaves the host, so Figma, the relay, and the server must all be on the same machine. There is no
  remote-Figma or remote-server arrangement on any route. One consequence is worth knowing before it
  is diagnosed as an install failure. The server attaches to an existing listener rather than
  starting a second one (§2). A foreign or stale process that already listens on that port therefore
  satisfies that check, and the symptom is the Figma panel never connecting.
- The standalone route (R3) delivers the tool surface without the guidance layer. R1 is the only
  complete route, and the only one that carries the skills, agents, hooks, and the Figma payload
  together.
- Platform support is per-route, and R1's hook layer carries a constraint the tool surface does not.
  See §3.10.

#### 3.10 Platform & identity constraints

Serves intents 3 and 15.

- R1 supports macOS and Linux. The MCP tool surface itself is platform-neutral. The hook layer
  is what carries the constraint. The Claude Code plugin's five hooks are POSIX shell scripts that
  call `jq` and `curl`. They therefore run only where a POSIX shell has both on the PATH. Native
  Windows provides neither, so R1 on Windows requires a POSIX shell that supplies them. Without one
  the hooks simply do not run, and identity injection and the presence status block are lost. The
  MCP tools keep working. A missing `jq` or `curl` therefore degrades the route rather than stopping
  it, and the failure is quiet enough to be worth stating in advance. R2 and R3 carry no hooks, and
  so no such constraint.
- The version lockstep guarantees the version-matched triplet (§6.3). On R1 the agent-side legs
  travel in one package, and the marketplace entry pins them to one version. On the other routes
  they come from the one release that stamps them all (§7). The runtime handshake (§6.2) adds the
  guarantee for the Figma leg, which no installer reaches.

### 4. Verify gates

Serves intents 7, 8, 9 and 10.

A change is **green** only when it passes the gate. The gate runs on two surfaces: locally on every
change, and in the cloud on shared branches.

#### 4.1 The headless gate

Serves intent 7.

Lint, type-check, and the test suite must pass. The test suite drives a mock Figma plugin over the
real relay. It therefore checks all transport and handler mechanics without a GUI. It runs through
the project's own toolchain, never an external package resolver. Such a resolver downloads a
different formatter and creates phantom lint failures.

#### 4.2 The install assertion

Serves intents 8 and 9.

A green test suite proves the code works. It says nothing about whether the product installs. The
install assertion closes that gap. The check begins from a **clean state**: no marketplace entry, no
cache for the Claude Code plugin, no leftover configuration. Install the Claude Code plugin. Then
check that it started. Packaging defects are exactly the class of failure that is invisible to the test suite
and total for the user.

`docs/specs/claude-plugin.md` §9 owns what the assertion checks. It enumerates the assertions:

- entry resolution.
- the server bundle present in the cache copy.
- the MCP server connecting.
- the package installed inert.
- skills and agents loading.
- `figma-setup` materialising the payload.
- `record_feedback` writing.

This spec owns where the assertion runs, and what it runs against. Before publication there is
nothing on the registry to install from. The assertion therefore takes two forms, and only one of
them is a gate:

| Form               | Installs from                                                        | Who runs it                                                                                                        | Proves                                                                                             | Cannot prove                                   |
| ------------------ | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| **Packed tarball** | a **locally packed tarball** of the package as built from the branch | **automation** — on every push and pull request, the release PR included (§4.4), and again inside the release, before publish (§7) | the package is complete, copies correctly, installs **inert**, and its server launches and answers | registry resolution — nothing is published yet |
| **Published**      | the **published** package, via the marketplace entry                 | a **human**, after the release — never the pipeline                                                                | the full list, registry resolution included — the artifact users actually receive                  | —                                              |

The tarball form is the only one available before publication, so it is what gates a change. An
ordinary release is proposed as a pull request (§7), so it also gates the decision to release at
all. It is **the release's last gate**. The pipeline publishes once it passes (§7). The form is
deliberately scoped to what a tarball can prove, and registry resolution is outside that scope.

The published form is a check a person runs after the release. It is not a pipeline step, and it
cannot be one. The operator installs the published package into a real, authenticated Claude Code
host. A CI runner is not such a host, and it cannot be made into one. The published form
is therefore an obligation the operator carries. The operator runs it on their own machine once the
release is out. Nothing in the pipeline catches what this check catches. A release that publishes
has passed every automated gate there is. A person runs this check afterwards. It checks that users
can actually install the release.

When that check fails, the operator does not leave the release standing. The operator withdraws the
published version from resolution. The operator deprecates that version, or unpublishes it where the
registry still permits that. The fix then ships as a new patch version. The operator releases that
patch the ordinary way, and checks it the same way again. A published version is immutable, so
repair is always forward.

**What withdrawal changes, and what it does not.** Withdrawal acts on the registry alone, so that
resolving that version warns or fails. It rewrites no history. By the time it happens the release
commit, its tag, and the GitHub release all exist, and they stay. The GitHub release is marked as
withdrawn, so the record says what happened. Withdrawal also leaves the marketplace entry on `main`
naming the withdrawn version. That is because the entry moves only when a release commit stamps it
(§6.4), and withdrawal stamps nothing.

That leaves a stated interval. In that interval the entry names a version a user can no longer
cleanly install. The interval opens at withdrawal. It closes when the follow-up patch release's
release commit lands on `main` and stamps the entry to the new number. Nothing else closes it. There
is no way to move the entry off a bad version except by releasing a better one. That is the whole
urgency of that patch. `main`'s tags are therefore the versions that were released, never the
versions that are installable. The entry is the versions the project currently offers. During this
interval that is not the same as the versions that currently resolve.

Neither form needs a GUI. Figma is not involved in either. What separates them is the host. The
tarball form needs nothing but a runner, so it runs in cloud CI as readily as locally. The published
form needs an authenticated agent host, so only a person ever runs it.

#### 4.3 The live-plugin gate

Serves intent 10.

A change to the Figma plugin must be checked live against real Figma before it is green. The headless
mock cannot exercise the Figma runtime. Apply ordering, strict validation, and connection lifecycle
appear only live. This gate is manual and GUI-bound (see `docs/live-verification.md`).

#### 4.4 Cloud CI

Serves intents 7 and 8.

The headless gate and the packed-tarball install assertion (§4.2) run in cloud CI on push and pull
request. Those jobs are distinct from the release pipeline. The published form has no meaning there.
That is because a branch has nothing on the registry, and a runner is no place to run it (§4.2). The
gate runs on push as well as on pull request. It therefore reaches every write to a shared branch,
however that write arrived. The push gates a merge pushed straight to `dev`, and it gates the release
pipeline's back-merge onto `dev` too.

The release pull request is a pull request like any other. This same job therefore stands between a
proposed release and the merge that cuts it (§7). But that pass does not protect a release. The
release pipeline runs the gate again, on the merged result, before it publishes (§7). That re-run is
the guarantee. No branch's history has to be trusted, because the pipeline gates the thing about to
be published as it stands. A hotfix committed straight to `main` (§5) meets the same job on the
push. Its gate therefore runs after the commit lands rather than before. It still meets the
pipeline's gate before anything is published.

The live-plugin gate cannot run in cloud CI. There is no GUI. It therefore stays a local step that a
person runs, and it is never a cloud-CI job.

### 5. Git model

Serves intents 11, 12, 13 and 14.

- **Branches.** `dev` is the **integration branch**. `main` is the **release and versioning
  branch**. Feature branches merge into `dev`, and isolated work uses worktrees. `dev` carries no
  release guarantee. It is where work is integrated, not a branch that is releasable by definition.
  `main` is also the repository's **default branch**. That is a settled property of the repository,
  not a convention that varies. It is what makes a release reachable by a user (§6.4). `main` takes
  no feature merges. Its writers are a closed set of three. The three are the merge of a release
  pull request, the release pipeline's release commit and tag (§7), and the owner's hotfix commit.
  The owner writes that commit directly through the GitHub web UI, on the exceptional terms below. A
  release pull request is the only merge into `main`. Ordinary work reaches `main` by landing on
  `dev` first and travelling in the next release. The hotfix is the one change that arrives another
  way, and it arrives as a commit rather than a merge. `main`'s tags are the list of versions that
  were released (§4.2).
- **What branch protection does, and what it does not.** Protection on `main` requires a pull
  request that carries a passing gate. It exempts named actors from that requirement. Here those
  actors are the release pipeline and the owner. That is the whole of what the platform enforces. It
  binds to actors and to the act of pushing, never to intent. It cannot tell a web-UI commit from a
  command-line push by the same exempted owner. It cannot tell a release pull request from any other
  pull request. So it does catch the two failures that matter most in practice. Those two are an
  unexempted writer pushing straight to `main`, and a pull request merged over a red gate. It does
  not catch an exempted actor writing whatever they like, and it does not catch a non-release pull
  request being merged. The closed set of three writers above is therefore a discipline the owner
  keeps, not a rule the platform enforces. What a lapse costs is what the hotfix path costs below,
  minus the deliberation. That cost is content on `main` that no gate saw before it landed, that no
  release has cut, and that `dev` knows nothing about.
- **The release flow.** An ordinary release is proposed as a pull request from `dev` into `main`.
  Merging that pull request cuts the release (§7). It merges with a true merge commit,
  non-fast-forward, never squashed and never rebased. That is load-bearing rather than stylistic. A
  squash or a rebase would discard the `dev`↔`main` ancestry, and every later back-merge would then
  replay the same conflicts forever. After the release, the pipeline merges `main` back into `dev`.
  The integration branch then carries the version that was just released instead of drifting
  permanently behind it. The back-merge carries everything `main` holds that `dev` lacks, not the
  release commit alone. A hotfix commit therefore travels back exactly like the release commit, and
  needs no route of its own.
- How hard the back-merge is depends on what it carries. Intact ancestry is what
  keeps it from replaying old history, but it does not make every back-merge trivial by itself. The
  release commit is trivial. It touches nothing but the stamped version files (§7), and no one edits
  those by hand on `dev` (§6.5). Nothing on `dev` can therefore compete with it. After an ordinary
  release that is the whole of what the back-merge brings. A hotfix carries code, and that code can
  meet a `dev` that has moved in the same files. A hotfix back-merge can therefore conflict. It is
  not guaranteed conflict-free. That is exactly why step 9 of the pipeline (§7) hands a back-merge it
  cannot complete to a person. Step 9 does not fail the release over it.
- How work reaches `dev`: either way is fine. A feature branch lands on `dev` either by pull
  request, or by a merge made locally and pushed. Both are allowed and neither is mandatory. The
  choice is about how much review a change wants, not about what a release may contain. Cloud CI
  gates both. It runs on push as well as on pull request (§4.4). It therefore gates a locally-made
  merge the moment that merge is pushed, rather than before. What a release rests on is not `dev`'s
  history. It is the release pipeline's own gate, run on the merged result before anything is
  published (§7). Every ordinary change goes this way and reaches users in the next release pull
  request. Urgency on its own is no reason to leave the path. The one case that is a reason is the
  hotfix below.
- The hotfix is the one exception, and it is deliberate. The owner may commit a fix directly
  to `main` through the GitHub web UI. That fix is then released by manual dispatch with an explicit
  version (§7). Manual dispatch exists to serve that case. That is because `main` has then advanced
  without a release pull request, and there is no label from which to compute a number.
  - **What it is for:** an urgent fix that cannot wait for everything else `dev` is holding.
    Releasing from `dev` releases all of `dev`. When that is the obstacle, and only then, the fix
    goes straight to `main`.
  - **What it costs, which is less than it looks.** It does not skip the gate that protects
    releases. The pipeline runs the headless gate and the packed-tarball install assertion against
    `main` before it publishes anything (§7). It does that exactly as it would for a release cut from
    `dev`. What the hotfix actually skips is integration on `dev`. The change is not exercised
    alongside whatever `dev` is holding until the back-merge brings the two together. The hotfix also
    skips review before landing. That is because a web-UI commit carries no pull request, and cloud
    CI meets it only on the push, after the fact (§4.4). If it touches the fig-plugin it also skips
    the live-plugin gate (§4.3), which no pipeline can run. Those are the real costs, and the
    operator carries them knowingly. That is what makes this a stated exception rather than a
    shortcut available to ordinary work.
  - **What it obliges:** the fix must be released promptly. The back-merge that the release runs must
    be finished, by hand if it conflicts (§7, step 9). Until the release, `main` carries content
    `dev` has never seen. Until the release, the next release from `dev` is not the whole of what
    `main` holds. And until the release no user has the fix, because the marketplace entry only moves
    when a release commit stamps it (§6.4). A hotfix committed and left there is not a shipped fix. A
    hotfix released but left out of `dev` is a fix the next release will not carry.
- **Merges.** Feature branches merge non-fast-forward, which preserves a legible topology. They use
  git's default merge message: `Merge branch 'x'` or `Merge branch 'x' into y`. Do not author
  a custom subject. The topology is what carries the meaning here. The branch name and the commits
  it brings say what happened. An invented merge subject only adds a second place for that to
  be described wrongly.
- **Commits.** Commits use Conventional Commits with scopes discovered from history. That includes
  the hotfix commit written straight onto `main`. The release pipeline authors exactly one commit of
  its own, `Release X.Y.Z` (§7). That commit sits deliberately outside the convention, so a release
  is unmistakable in the log. The pipeline's only other write is the back-merge onto `dev`, which
  authors nothing. The back-merge moves what `main` already carries. It fast-forwards where it can,
  and otherwise records the merge commit that a merge requires.
- **The pipeline's pushes.** The release pipeline pushes on its own behalf. Its writes are direct
  pushes, never pull requests. That is what its actor exemption exists for. They are enumerated and
  closed. They are the release commit on `main`, the tag on that commit, and the back-merge onto
  `dev` (§7). The pipeline writes to no other branch, and it authors no content beyond the release
  commit.

### 6. Versioning

#### 6.1 Single version-of-record

Serves intent 15.

There is one authoritative version, and the repository's root manifest holds it. A release bumps that
number. The release then stamps it into every artifact's own version field, so a release is a single
number across all three products. The stamp derives the per-artifact versions, and they are never
edited independently. A label on the release pull request decides which number each release takes,
and the pipeline computes it (§6.5). Where there is no pull request to label, the operator gives the
number explicitly on manual dispatch (§7).

#### 6.2 Semver & the handshake

Serves intent 16. It applies principle 2 and `docs/specs/version-handshake.md`.

Semantic versioning applies. Per **principle 2**, a breaking wire change bumps the minor.
Patch differences are always compatible. That is why a breaking release carries the label
`release:minor` and not `release:major` (§6.5). At connect time the Figma plugin and the server
compare major.minor only (`docs/specs/version-handshake.md`). The handshake refuses a mismatch.
Matched-build pairs always agree. They are the normal case, since all products ship together.

#### 6.3 Version lockstep

Serves intent 15.

Every version field in the repository is always equal to every other. Each field is a rendering of
the single version-of-record (§6.1), and one release stamps all of them together. The complete
set is the source the stamp reads, and the four fields it writes. A release commit carries that set
(§7):

| Field                                                       | Role                     | Read by                                                          |
| ----------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------- |
| the **root manifest's** version                             | the **version-of-record** | the stamp, as its source; the pipeline, to compute the next bump |
| the Claude Code plugin manifest's version (`plugin.json`)   | stamped                  | the agent host — it is the plugin's **cache key**                |
| the published npm package's manifest version                | stamped                  | npm, at install time                                             |
| the marketplace entry's own version                         | stamped                  | the host, when listing and checking the entry                    |
| the marketplace entry's nested **npm source** version       | stamped                  | the host, to decide which package version to fetch               |

The marketplace entry carries two version fields: its own, and the nested one naming the npm
source. The stamp writes both. An entry whose source version lagged would resolve a package the
entry does not describe. The Claude Code plugin's manifest must carry a version, because the host
uses it as the cache key. That reason and the shape of the entry itself are packaging mechanism,
specified by `docs/specs/claude-plugin.md` §3 and §5. What follows from it here is the release
consequence. The stamp writes one number into every field at once, so a release is a single version
across every artifact.

The lockstep makes two of the three legs need no runtime check. The server bundle and the
Claude Code plugin's metadata are the same artifact. A version mismatch between the server and
the Claude Code plugin is therefore structurally impossible. Only the Figma leg can drift. The
user imports it, and it is never silently updated. That drift is precisely what the connect-time
handshake refuses (§6.2).

#### 6.4 Tags & install-time resolution

Serves intent 17.

Every release is tagged `vX.Y.Z`, on the one commit that carries its stamped version files (§7). The
marketplace entry names the exact package version, so an install resolves that version rather
than whatever happens to be newest. The fig-plugin payload rides along inside the same package
at the same version. The package therefore carries "Exact same version across the triplet" for the
agent-side legs. The handshake (§6.2) enforces it at runtime for the leg the user imports by hand.

The user-facing marketplace entry is read from `main`. The marketplace is git-sourced from this
repository (`docs/specs/claude-plugin.md` §3). A user's marketplace-add and marketplace-refresh
resolve the repository's default branch, which is `main`, settled (§5). That is what
makes the release commit user-visible. The version a user can install is the one stamped into the
entry on `main`. A release is therefore only reachable once the pipeline has pushed its release
commit there. Only then can the operator run the published-form check at all (§4.2).

Reaching `main` is not the same as being released. The entry moves only when a release commit
stamps it. A commit that arrives on `main` outside a release therefore changes nothing a user
resolves. Such a commit is a hotfix awaiting dispatch (§5), or a merge whose pipeline aborted (§7).
The entry still names the last released version. This is what obliges a hotfix to be released rather
than merely committed.

#### 6.5 How the version is chosen

Serves intent 16 and MM1.

No version field is ever edited by hand. The pipeline is the only writer. It settles the number,
then stamps it into every artifact (§6.1, §7). An ordinary release settles the number from a label on
the release pull request (§5). The pipeline reads the label and applies that bump to the current
version-of-record. Where there is no pull request to label, the operator supplies the number to the
pipeline at dispatch. That is the hotfix path (§5). The pipeline stamps the number the same way (§7).

Only CI can bump the versions, and this is mandatory. No commit on any branch moves a version field.
The release commit the pipeline creates (§7) is the only commit that may touch the four stamped
manifests. Those manifests are `package.json`, `plugin/package.json`,
`plugin/.claude-plugin/plugin.json`, and `.claude-plugin/marketplace.json`. A change's compatibility
meaning travels as the release-PR label, never as a stamp. A breaking change on `dev` obligates
`release:minor` on the next release pull request, and edits nothing. A commit whose diff moves a
version field is a defect. Revert it. **Exception, tests only:** an agent may change a version field
in the working tree to run a test. One example is a change that forces the handshake mismatch
banner. The change stays uncommitted, and the agent reverts it when the test ends.

| Label on the release PR | Bump      | When it is applied                                                                        |
| ----------------------- | --------- | ----------------------------------------------------------------------------------------- |
| `release:patch`         | **patch** | when the release **breaks nothing** — the ordinary case                                    |
| `release:minor`         | **minor** | whenever the release contains a change that **breaks compatibility**                       |
| `release:major`         | **major** | by the human alone, to mark a **milestone**; it carries no compatibility meaning whatsoever |
| _(no label)_            | **patch** | the fallback — an unlabelled release resolves to a patch release                            |

Every release pull request is expected to carry a label. The label is a statement, not a
requirement. An unlabelled release still resolves to a patch, and the pipeline computes the same
number either way. What differs is what a reviewer can read. `release:patch` says the
compatibility question was asked and answered: this release breaks nothing. Silence answers
nothing. An unlabelled release is indistinguishable from one nobody thought about, which is
precisely the failure below. That is why the explicit patch label exists, and why it is preferred
to the fallback.

**Release-PR review checklist: the shipped spec snapshots.** The Claude Code plugin ships
`plugin/skills/figma-design/references/grammar.md` as a self-contained copy of
`docs/specs/expression-formats.md`. That spec does not ship. A release that changed the expression
grammar must carry the matching snapshot update. A snapshot that lags its spec ships a skill that
teaches an old grammar. Check that the pair moves together on every release pull request that
touches the grammar.

The labels are named for the number they move, not for the size of the change. Under
**principle 2** those two things are not the same. Principle 2 shifts this project's semver down one level. A
breaking change bumps the MINOR, and patch is reserved for non-breaking changes (§6.2). Ordinary
semver instinct reads breaking → major, and minor → "a small change". That instinct is therefore
wrong here, and wrong in both directions:

- Reading `release:minor` as "a minor change" leaves a breaking release unlabelled, or labels it
  `release:patch`. Either way the release ships a breaking change as a patch. This is the dangerous
  mistake. Patch differences are declared always compatible, so the connect-time handshake accepts
  the mismatched pair (§6.2). That handshake compares major.minor only. The break then
  appears as corrupted behaviour instead of a refused connection, which is the exact failure principle 2
  exists to prevent. A patch label asserts compatibility. It does not establish it, and a wrong one
  is as damaging as none.
- Choosing `release:major` because the release breaks compatibility is wrong the other way.
  It is at least safe. The handshake catches a major bump too. But it spends a milestone number on
  an ordinary breaking change, and leaves the history unable to say which releases were milestones.
  `release:major` states significance, never compatibility.

The single check that catches both is a question: does this release break compatibility? If yes, it
is `release:minor`, whatever else it may also be. The **Breaking changes** section of the release
pull request says the same thing in words, which is what makes the label reviewable (§7).

A release pull request carries exactly one of these labels. Should more than one be present, the
larger bump wins. That is a simple, predictable resolution, chosen over a hard failure. It can only
over-state the version, never under-state it, which is the direction that matters. The handshake
still catches an over-stated version. It does not catch an under-stated one (§6.2). Over-stating is
not free, though. `release:patch` alongside `release:major` releases a major, and spends a milestone
number nobody meant to spend. The rule resolves a contradiction safely. It does not make loose
labelling safe, and it is no defence at all against the mislabelling above. That mislabelling
under-states by carrying the wrong label or none.

The labels are read as of the merge. The pipeline is keyed on the merge event. It reads the
labels the pull request carried at that moment. A label added, changed, or removed afterwards
therefore does not change the release. A re-run replays the same event, so it reads the same labels
and computes the same number. Re-labelling and re-running is therefore not the correction it looks
like. The correction for a mislabelled release is manual dispatch with an explicit version (§7),
which replaces this computation entirely.

### 7. Release

Serves intents 18, 19 and 20.

An ordinary release is a pull request from `dev` into `main` (§5). Opening it proposes the release.
Merging it cuts the release. Nothing is versioned, built, or published by hand. The pipeline computes
the version from a label on that pull request (§6.5), and everything after the merge is the
pipeline's work. The one path that does not begin with a pull request is a hotfix released by manual
dispatch (§5, and the triggers below). It runs the same pipeline against `main`. It differs only in
its trigger, and in where its version comes from.

The operator's part is three acts:

1. **Open the release pull request** from `dev` into `main`, with the title and body below.
2. **Label it**: `release:patch` when the release breaks nothing, `release:minor` if it contains a
   breaking change, `release:major` for a milestone. One label, always present. An unlabelled PR
   still releases as a patch. But the label is what makes the version decision reviewable (§6.5).
   Read §6.5 before labelling. Under principle 2 a breaking change bumps the minor. So the label is named for
   the number it moves, not for the size of the change. Ordinary semver instinct gets it wrong.
3. **Merge it**, once the pull-request gate is green. The release pull request is a pull request
   like any other. §4.4's headless gate and packed-tarball install assertion therefore run on it before it
   can land.

The title and body of the release pull request are the human-written half of the release notes, so
they take one standard shape:

- **Title**: `release: <one line naming what this release contains>`. It carries no version number:
  the number does not exist until the pipeline computes it.
- **Body**: three headings, all three always present. **Highlights**: what changed, told to a user.
  **Breaking changes**: `none` when there are none. **Upgrade notes**: what an installed user must
  do, or `none`.

A non-empty **Breaking changes** section and the `release:minor` label imply each other. Either one
without the other is a mislabelled release. Checking that pair against itself is the one review the
release pull request needs beyond its gate.

On the merge, the pipeline runs. It is keyed on the pull request closing as merged. The pull request
holds the label the version depends on, so the pull-request event is the one that carries it. The run
checks out `main` as it stands, never a pull request's merge ref. The release commit it prepares
takes that tip as its parent.

The one precondition: has `main` moved? Before it does any work, a run that a merge started checks
that `main`'s tip is still the commit that started it. If it is not, the run refuses and does
nothing: no gate, no stamp, no build. That single check is the whole of the pipeline's concurrency
and staleness discipline. That is because every way a release goes wrong here is the same event. The
event is a second release pull request merged behind this one, a hotfix landing while the run
started, a run that waited its turn. A queued run is guaranteed to fail it, since the run ahead
pushes a `Release` commit onto `main`.

Manual dispatch is exempt. No commit starts it, and it is the deliberate override: release whatever
`main` holds now, at the version given. A refusal is therefore a handoff, never a dead end.

Its steps:

1. **Install** dependencies reproducibly from the committed lockfile.
2. **Gate**: run the headless gate (§4.1). A failing gate aborts the release. Nothing is published on
   red, and the merge stands (below).
3. **Settle and stamp the version**: on the merge trigger, derive the bump from the labels the pull
   request carried at that moment (§6.5). Apply that bump to the version-of-record in the root
   manifest. On manual dispatch, take the version string given. Either way, stamp that number into
   every version field (§6.1, §6.3). The stamped files become the release commit. The pipeline
   prepares that commit here, and pushes it at step 7.
4. **Build**: the server bundle and the fig-plugin payload into the Claude Code plugin's package, and
   the fig-plugin archive.
5. **Assert the install, packed-tarball form** (§4.2) against the just-built package, from a clean
   state. A failure aborts the release for the same reason a red gate does: an artifact that cannot
   be installed is not a release. This is the release's last gate. Everything after it is publication
   and record-keeping. The operator's published-form check afterwards covers what a tarball cannot
   reach (§4.2).
6. **Publish**: the Claude Code plugin's package to npm. A published version is immutable, so the run
   never publishes over an existing version. If that exact number is already on the registry, the run
   skips the publish as already done and continues into the git steps. The precondition above is what
   makes that safe. `main` has not moved, so the number on the registry is this release's.
7. **Push the release commit and its tag** to `main`, on top of the tip the run checked out. That
   tip is the merge commit of the release pull request after an ordinary release. On a dispatched
   release it is the hotfix or other commit that advanced the branch. The push is a fast-forward and
   is never forced. Should `main` have moved in the interval since the checkout, the push is refused
   and the run stops. That leaves the published-but-unpushed residue governed below.
8. **Create the GitHub release** at that tag, carrying the fig-plugin archive and the release notes.
   The notes are the commit list generated from the Conventional Commits since the previous tag.
   Where a human-written half exists, it precedes that list. That half is the body of the release
   pull request on the merge trigger. On dispatch it is nothing. A dispatch has no pull request to
   take a body from. A dispatched release's notes are therefore the commit list alone. They are
   edited afterwards on the GitHub release when more is wanted, which is exactly what nothing
   published can be. A GitHub release already sitting at that tag is updated, not duplicated.
9. **Back-merge `main` into `dev`**, one of the pipeline's direct pushes (§5). The integration branch
   therefore carries the version just released rather than drifting behind it. This step alone cannot
   fail the release. By the time it runs the version is published and tagged. The pipeline therefore
   hands a back-merge it cannot complete on its own to the operator to finish. Nothing is unwound.

The pipeline is re-runnable, because each step is a no-op once its own effect exists. That is true
for either trigger. The run skips the publish when the number is on the registry (step 6). It skips
the tag push when the tag is already there. It updates the GitHub release rather than duplicating it.
And the stamp is deterministic: one bump applied to one version-of-record. A re-run therefore
rebuilds the identical release commit. That commit is what lets a re-run push git state a previous
attempt built and lost.

What differs between the two triggers is who guarantees the effects a re-run finds are its own. On
the path a merge starts, the precondition does it. The run reaches that point only when `main` is
still the commit that started it. Manual dispatch is exempt from the precondition, and it is the
trigger every recovery routes to. On manual dispatch nothing checks it, so the operator asserts it by
choosing the version. Naming a number whose published artifact was built from different content is
the one way to attach a release to something it does not describe. No mechanism prevents it.

The predicate throughout is whether `main` moved, never whether two builds match. The release build
is not byte-reproducible, so comparing artifacts would refuse honest re-runs. Branch movement is the
question that can actually be answered.

When the pipeline does not release, the merge stands. A refused precondition, a red gate at step 2,
or a failed tarball assertion at step 5 all stop the release. But the release pull request has
already merged, so `main` sits ahead of its last tag, carrying what the merge brought. That is a
valid resting state, not a corruption. `main`'s invariant is that its tags are the versions that
were released, not that its tip is always tagged. Nothing is unwound and no revert is warranted.

The recovery depends on what failed. And "back-merge" is not one of the routes. That word names the
pipeline's `main` → `dev` push (§5). That push cannot carry a fix in the direction a release needs.

- `main` moved. The precondition refused the run, so nothing at all happened: no gate, no publish, no
  push. Manual dispatch cuts the release. It releases `main` as it now stands, at the version the
  operator supplies. There is nothing to undo first, which is the point of checking before doing any
  work.
- The failure was transient: infrastructure, a flake, a step that will pass unchanged. Re-run the
  same workflow run. It replays the same event and reads the same labels (§6.5), so it cuts the same
  release. If `main` moved meanwhile, the precondition refuses the run instead, and the case above
  applies.
- The failure was the content. The fix is ordinary work. It lands on `dev` the way any change does.
  A new release pull request from `dev` into `main` then carries it across and cuts the release on
  merging, exactly as any release does. That merge carries the untagged merge already sitting on
  `main`. `dev` holds its content already, since the aborted release came from `dev`. Nothing
  therefore has to be rescued out of `main` by hand.
- The number itself has to change: a mislabelled release (§6.5), or a version that must be chosen
  rather than derived. That is manual dispatch with an explicit version, below.

Publishing precedes the push, deliberately. Git must never claim more than the registry holds. A
published version is immutable. So if the commit and tag went first and the publish then failed, git
would permanently record a release that does not exist. It would also burn the number that records
it. The reverse residue is published, not yet pushed. It is the recoverable one. The release commit
is only in the run's workspace, and it does not outlive that workspace. But the stamp is
deterministic. A re-run or a manual dispatch at that same number, while `main` is unmoved, rebuilds
that identical commit and pushes it. It skips the publish that already succeeded.

Reconciling that residue is the next act, not an optional tidy-up. It is also time-sensitive. Once
anything lands on `main`, that number can no longer be finished. That is because the release commit
would no longer sit where it was built to sit. Manual dispatch then simply cuts the release again at
a new number. Every release stamps its own commit, so a fresh number is always available and nothing
is ever overwritten. The operator withdraws the stranded version from resolution (§4.2). No release
ever cut it, and no marketplace entry ever named it. Leaving it installable would offer users a
version the project never stood behind. There is never a rewrite of `main`.

**The release commit.** The pipeline lands exactly one commit of its own on `main` per release, on
top of whatever advanced the branch. After an ordinary release that leaves two commits: the release
PR's merge commit, and the release commit on top of it. After a dispatched release it leaves one.
That one sits on whatever advanced `main` without a pull request. That is a hotfix commit (§5), or a
merge whose release the pipeline failed to cut. The release commit's message is `Release X.Y.Z`. Its
content is the stamped version files and nothing else. Those files are the root manifest, the
Claude Code plugin's manifest, the published package's manifest, and the marketplace entry. The
entry carries both its own version and its nested npm source version (§6.1, §6.3). The tag `vX.Y.Z`
sits on that commit, always the release commit, never whatever it was stacked on. `main`'s tags are
therefore the list of releases that were cut, each naming the version its commit stamped.

**Triggers.** Two, and no others:

| Trigger                                                                   | Which version is released                                          | What it is for                        |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------- |
| the **release PR merging** into `main`                                     | computed from the pull request's label (§6.5)                       | every ordinary release                 |
| **manual dispatch** from the GitHub web UI, given an explicit version string | exactly the string given — the label computation is not consulted | releasing a `main` that no pull request produced — a **hotfix** (§5) above all |

Manual dispatch runs the same steps against `main` as it stands, and is exempt from the precondition.
No commit starts it, and it has nothing to compare against. Releasing a `main` that has moved is
precisely what manual dispatch is for. Its defining case is a `main` that advanced without a release
pull request. That is exactly what a hotfix commit leaves behind (§5). There is then no label to
read, so the pipeline cannot compute the version, and the operator must supply it. The operator
settles it by the same question the labels ask, since a hotfix either breaks compatibility or does
not (§6.5). The same path answers a run the precondition refused. It answers a pipeline that failed
partway, a mislabelled release (§6.5), and a number that has to be chosen rather than derived.

The version a dispatch is given must be at least the current version-of-record. A lower number would
stamp every artifact backwards. The pipeline does not check this. It stamps the string it is given.
Like the closed writer set on `main` (§5), this is operator discipline, and it is left there
deliberately. Dispatch is the override, and an operator choosing the number is the whole point of the
trigger. Giving a number that is already published has one legitimate use only. That use is finishing
the git side of a published-but-unpushed version while `main` is unmoved (above). Anything else on
`main` takes a new number, which is always available, since every release stamps its own commit. A
dispatched release's notes are the generated commit list alone (step 8).

What a release leaves behind: the `Release X.Y.Z` commit on `main`, with the tag `vX.Y.Z` on it.
On an ordinary release the merge commit of the release pull request precedes that commit. On a
dispatched release whatever advanced `main` precedes it. A release leaves one published npm version.
It leaves one GitHub release at that tag, carrying the fig-plugin archive and the notes. It also
starts a back-merge of `main` into `dev`, which carries everything `main` holds that `dev` lacks.
The pipeline completes that back-merge where it can, and hands it to a person where it conflicts
(step 9, §5). A finished back-merge is therefore what the release is obliged to end with. The
release's success alone does not prove it.

A release publishes two artifacts, and nothing else:

| Artifact                                                                                        | Consumed by                                                                      |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| the published **plugin package** (server bundle + skills + agents + hooks + fig-plugin payload) | the Claude Code route (**R1**), and the standalone server's `bin` entry (**R3**) |
| the **fig-plugin archive**                                                                      | the hand-imported Figma leg (**F2**) — route **R3**                              |

Nothing that is built is committed. The release builds those outputs and publishes them to their
registries. The repository carries source. The release commit is not an exception. It carries stamped
version files only, never the server bundle or the fig-plugin payload it stamps. The server bundle is
therefore not in git, and needs no freshness check. An artifact and its source cannot drift when the
artifact only ever exists downstream of a release. What a release does need to prove is that the
thing it ships installs. That proof is the install assertion (§4.2): the packed-tarball form as the
release's last gate, and the operator's published-form check after it.

### 8. Local install-and-test

Serves intents 1 and 8.

The developer can build and install the whole triplet on their own machine, to exercise the real
install routes (§3) before a release. This path builds all three products. It installs or refreshes
the agent-side package into the local agent environment. That package carries its skills, agents, and
hooks. The path prepares the fig-plugin for import. It starts the server + relay. It checks a
round-trip. It is the local counterpart of the install assertion (§4.2). It also complements the fast
per-change reload loop for the Figma plugin, used during development.

## Acceptance criteria

Run each command from the repository root.

- [ ] `{ jq -r .version package.json plugin/package.json plugin/.claude-plugin/plugin.json; jq -r '.plugins[0].version, .plugins[0].source.version' .claude-plugin/marketplace.json; } | sort -u | wc -l` prints `1` (intent 15).
- [ ] On a branch that is not a release, `git diff origin/dev...HEAD -- package.json plugin/package.json plugin/.claude-plugin/plugin.json .claude-plugin/marketplace.json | grep -E '^[+-] *"version"'` prints nothing (MM1).
- [ ] For each release tag `vX.Y.Z`, `git diff-tree --no-commit-id --name-only -r 'vX.Y.Z^{commit}'` prints only the four stamped manifests (MM1, intent 20).
- [ ] `git ls-files plugin/bin plugin/figma-plugin plugin/LICENSE packages/figma-plugin/dist` prints nothing (intent 20).
- [ ] `gh release view vX.Y.Z --json assets -q '.assets[].name'` prints `figma-plugin.zip` (intent 20).
- [ ] `grep -c -E '^  (push|pull_request):' .github/workflows/ci.yml` prints `2` (intent 7).
- [ ] `grep -q 'bun run verify' .github/workflows/ci.yml && grep -q 'scripts/assert-install.sh' .github/workflows/ci.yml` exits 0 (intents 7 and 8).
- [ ] `grep -q 'types: \[closed\]' .github/workflows/release.yml && grep -q 'workflow_dispatch:' .github/workflows/release.yml` exits 0 (intent 18).
- [ ] `gh repo view --json defaultBranchRef -q .defaultBranchRef.name` prints `main` (intent 11).
- [ ] `jq -r '.mcpServers[].command' plugin/.mcp.json` prints `bun` (intent 2).
- [ ] `jq -r '.editorType[]' packages/figma-plugin/manifest.json` prints `figma` (intent 4).
- [ ] With a server process that started before the run, `bun run install:local` prints the PID of that process and a `kill` command, and the process still runs after the script ends (intent 5).
