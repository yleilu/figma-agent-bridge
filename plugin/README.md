<p align="center">
  <img src="https://raw.githubusercontent.com/yleilu/figma-agent-bridge/main/packages/branding/assets/logo-128.png" width="72" alt="Figma Bridge" />
</p>

<h1 align="center">Figma Bridge</h1>

<p align="center">Drive Figma from Claude Code — design, review, and file feedback.</p>

---

The Claude Code plugin **Figma Bridge** bundles the skills, agents, and hooks. It also
bundles the MCP server and the Figma plugin payload. An AI agent uses them to build and
review Figma designs over the MCP bridge.

## Requirements (Claude Code)

This Claude Code plugin runs its server with [Bun](https://bun.sh). Most developers
already have it. Bun has to be on the PATH before the agent host starts, because a
running session keeps the PATH it started with. The agent host is the desktop app or the
`claude` CLI. A running session never sees a `bun` installed after it. Install Bun first.
Or install it, then quit the host and reopen it.

```bash
# check, and install if missing (macOS / Linux):
command -v bun >/dev/null || curl -fsSL https://bun.sh/install | bash
# Windows (PowerShell):
#   powershell -c "irm bun.sh/install.ps1 | iex"
```

There is no toolchain-free alternative. Every install route runs the server on your own
Bun. So a machine without Bun cannot run Figma Agent Bridge. The repository README's
[Install section](https://github.com/yleilu/figma-agent-bridge#install) lists every route.

Figma Bridge is supported on macOS and Linux. On Windows the Claude Code plugin runs
degraded. See [Requirements](#requirements).

## Install

### 1. Install the plugin

An install is always two steps. Add the marketplace, then install the Claude Code plugin
from it. You can take them wherever you already are. There are four surfaces and three
command forms: the Directory, the Code surface, the CLI in a session, and the CLI from a
shell. The two slash-command surfaces are identical, so they are written once below. The
desktop app and the CLI share one state for Claude Code plugins. So every form creates
the same install, and a Claude Code plugin installed from one is there in the other. On
the desktop app the Code surface is the supported one. On its chat surfaces the skills
load, but the Claude Code plugin's MCP tools are not guaranteed to be bridged. That leaves
the agent knowing how to design and unable to.

**Desktop app, the Directory.** Use the Directory's **add-a-repository** action and point
it at this repository, `yleilu/figma-agent-bridge`. That syncs the marketplace and does
nothing else. Then, from the listing that appears, install **Figma Bridge**. If you stop
after the first step, the install stays half done. Nothing has gone wrong, but no Claude
Code plugin is installed yet.

**Slash commands, the Code surface or the CLI.** The same two steps, typed:

```
/plugin marketplace add yleilu/figma-agent-bridge
/plugin install figma-agent-bridge@figma-agent-bridge
```

**Shell, for scripting.** The same two steps, outside a session:

```bash
claude plugin marketplace add yleilu/figma-agent-bridge
claude plugin install figma-agent-bridge@figma-agent-bridge
```

The `figma-agent-bridge@figma-agent-bridge` slug is `<plugin-name>@<marketplace-name>`.
Both names derive from this repository, hence the repeat. Reload or restart the host
afterwards, so it starts the MCP server.

The marketplace is on GitHub. The Claude Code plugin itself is published to the npm
registry. The install downloads that package and copies it into Claude Code's own cache
of plugins. The package holds the server bundle, the skills, the agents, the hooks, and
the Figma plugin payload, all in one. Nothing is downloaded afterwards, nothing is built,
and there are no dependencies to install. Claude Code then starts the MCP server with the
`bun` on your PATH.

### 2. Verify the server started

A successful install does not by itself prove the MCP server started. That only happens on
the reload. Check the host's list of MCP servers. `figma-agent-bridge` should be there and
connected. Its tools should appear under the namespace

```
mcp__plugin_figma-agent-bridge_figma-agent-bridge__*
```

That prefix is specific to the route that installs the Claude Code plugin. A server you
register by hand appears as `mcp__figma-bridge__*` instead. So the namespace also reports
which one you actually talk to. No server in the list means the server never started. See
[Troubleshooting](#troubleshooting).

### 3. Set up and import the Figma plugin

Ask Claude to run the `figma-setup` skill. It is a skill, not a slash command, so you ask
for it rather than type it. It writes the Figma plugin files to a stable location you own.
It reports the exact path to import:

```
~/.figma-agent-bridge/figma-plugin/manifest.json
```

Then do these steps in the Figma desktop app. The browser cannot import a manifest.

1. Import the Figma plugin: **Plugins → Development → Import plugin from manifest…**
2. Select the `manifest.json` at the path `figma-setup` reported.
3. Run it from **Plugins → Development → Agent Bridge**.

It appears in a design file only. Agent Bridge is a design-editor Figma plugin. It appears
in the Development menu of a Figma design file, and nowhere else. It does not appear in
FigJam, in Slides or in Dev Mode. In the wrong editor the entry is simply absent. That
reads like a failed import, but it is not one.

Opening it is the entire connection step. The panel auto-connects to the relay that the MCP
server manages. There is no Connect button and no channel id to copy anywhere.

Leave the manifest and the `dist/` folder next to it together. The manifest points at
`dist/code.js` and `dist/ui.html` relative to itself. Figma remembers the path you imported.

You import once. On an upgrade, ask Claude to run `figma-setup` again. That is what
replaces the files at that same path. It does not happen on its own. Figma re-reads them
the next time it runs the Figma plugin, so a new version needs no re-import.

**Upgrading, in order:** refresh the marketplace → update the Claude Code plugin → reload
or restart Claude Code → re-run `figma-setup` → no Figma re-import. Skip the `figma-setup`
step, and Figma keeps running the old build. The server then refuses that build at connect
time, on a version mismatch.

## Requirements

- macOS or Linux. See the platform note below.
- Claude Code (latest)
- Figma desktop (not Figma in browser)
- Bun, on the PATH before the agent host starts. See [Requirements (Claude Code)](#requirements-claude-code).
- npm, used once, at install time, to download the package
- git, used once, to add the marketplace

**Platform.** The MCP tools are platform-neutral. The hooks are not. Figma Bridge ships
five POSIX shell hooks that call `jq` and `curl`, and native Windows supplies neither. On
Windows the tools keep working. But without a POSIX shell that provides `jq` and `curl`,
the hooks simply do not run. You lose agent identity injection. You also lose the presence
status block at turn start. Nothing reports that, which is why it is worth knowing up
front.

## Usage

Once installed, the `figma-agent-bridge` MCP server is available in every Claude
Code session. Ask Claude to read, create, or edit Figma frames. Claude routes the calls
through the relay to the Figma plugin that runs in your open document.

`figma-setup` has a second, separate job. On request it creates a `figma-bridge-prefs`
skill you own and can edit. That skill holds your personal or team house style, and the
designer and reviewer follow it. The style covers the spacing scale, the tokens, the type
ramp, the naming, and the review standards. It is not created as a side effect of the
Figma plugin setup. Ask for it when you want it. Without it, you get the basic
professional defaults.

## Troubleshooting

`bun` is not found. Either you installed it after the agent host started, or it is not
installed at all. A running session keeps the PATH it started with. Install it if it is
missing. Then quit the host and reopen it. The server runs on Bun and nothing else.

The Figma panel never connects. The relay binds loopback port 18080. If another process
already holds it, the server attaches to that stranger instead of starting its own. Free
the port. Keep Figma, the relay, and the server on the same machine.

Agent Bridge is missing from Figma's menu. The editor is wrong. It appears under
**Plugins → Development** in a Figma design file only. Open one and look again.

## Teardown

You remove it cleanly in four steps, because an install leaves files in four places:

1. Uninstall the Claude Code plugin, from whichever surface you installed it on. That
   surface is the Directory, the slash commands in a session, or the shell. That removes
   the cached package. The package holds the server bundle, the skills, the agents, the
   hooks, and the packaged copy of the Figma payload.
2. Remove the marketplace entry too. If it stays, it keeps offering the Claude Code plugin
   for reinstall.
3. Remove the imported Figma plugin. In Figma desktop, remove Agent Bridge from
   **Plugins → Development**. That is the same list you imported it into. Do this before
   step 4. Figma stores absolute paths, so if you remove the files first, an entry points
   at nothing.
4. Remove the materialised payload. It is outside the cache of plugins, so the uninstall
   does not touch it:

   ```bash
   rm -rf ~/.figma-agent-bridge
   ```

   That removes the active copy and every per-version copy beside it.

## Architecture

```
Claude Code (MCP client)
  └── bin/server.js — the installed plugin's server bundle (MCP server + relay, run via bun)
        └── WebSocket relay  ←→  Agent Bridge Figma plugin (Figma desktop)
```

The bundle runs in two modes:

- Default (no flags): the MCP stdio server. Claude Code connects to it.
- `--relay`: the WebSocket relay server. The MCP server starts it automatically, on demand.

## Releases

Every release publishes:

- the package for the Claude Code plugin, to the npm registry. It holds the server bundle
  plus the skills, agents, hooks, and Figma plugin payload. The Claude Code route installs
  it. The standalone-server route runs it through the package's `bin` entry.
- the Figma plugin archive, to GitHub Releases. You use it to import the Figma plugin by
  hand.

The pipeline builds everything at release time. Nothing built is committed to the
repository. A release is cut by merging a release pull request from `dev` into `main`. The
pipeline computes the version, stamps it into every artifact, and publishes. No version
field is edited by hand.

## License

MIT
