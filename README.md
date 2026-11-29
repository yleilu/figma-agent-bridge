<img src="packages/branding/assets/logo-128.png" width="88" alt="Figma Agent Bridge" />

# Figma Agent Bridge

[![CI](https://github.com/yleilu/figma-agent-bridge/actions/workflows/ci.yml/badge.svg)](https://github.com/yleilu/figma-agent-bridge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

An MCP bridge that lets an AI agent read and build Figma designs. The agent talks
MCP to a server. The server forwards commands over a WebSocket to the **Agent
Bridge** Figma plugin. The Figma plugin runs them against the live document. It
then returns the results over the same pipe.

## Why this exists

figma-agent-bridge builds production-ready Figma files, not throwaway mockups.
Every node carries a name, a description, and structured context alongside it. So
an agent understands what a piece is and how to treat it. The next person to open
the file understands it too. Neither one re-derives intent from scratch. It is a
full 51-tool read/write facade. It covers nodes, structure, the design system,
and dev handoff. It is self-hosted and has no rate limits. It works on any Figma
plan, free tier included.

## Features

- **Everything organized, no orphan shapes.** Every build reads your real
  components, variables, and styles, the way you would build it by hand. No build
  creates a disconnected one-off that breaks your system.
- **Continuous context, not one-shot reads.** Every node carries a name, a visible
  description, and hidden structured context. The same read returns all three. So
  intent travels with the file and does not get lost between sessions.
- **Built for token efficiency.** A whole-tree build and a bulk edit each happen
  in one step. Even a massive file scans safely. A paginated, cursor-based read
  never tries to take more than an agent can hold.
- **Self-hosted, no rate limit.** The bridge runs on your own machine, so there is
  no call quota to hit mid-project. It works the same on a free Figma account as
  on a paid one.

See [docs/specs/tool-surface.md](docs/specs/tool-surface.md) for the full tool catalogue.

## Install

The Claude Code plugin and the standalone server both resolve from the
`figma-agent-bridge` package on npm. Each GitHub release carries the matching
`figma-plugin.zip`. All three routes below work.

Every route needs [Bun](https://bun.sh) and the Figma desktop app. A Figma plugin
arrives by manifest import. The browser cannot import a manifest.

**Windows (route R1):** the MCP tools work the same as anywhere else. The Claude
Code plugin's five hooks, identity injection and the presence status block, are
POSIX shell scripts that call `jq` and `curl`. Native Windows has neither, so
those hooks quietly do not run without a POSIX shell that provides them. Nothing
reports an error. The hooks just do not fire. R2 and R3 ship no hooks, so they
are not affected.

The three routes match the ones in
[docs/specs/dev-ops.md](docs/specs/dev-ops.md) §3. R1 is the only complete one.

### R1. Claude Code plugin — the primary route

Server, skills, agents, hooks, and the Figma plugin payload arrive together. There
are two host surfaces and one Claude Code plugin. An install on either surface
appears on the other.

**Claude Desktop:** use its Code surface. On the chat surfaces the skills load,
but the MCP tools are not guaranteed to be bridged.

1. Install Bun. Then open or reopen Claude Desktop. A session that already runs
   will not see a freshly-installed `bun`.
2. In Claude Desktop, open the directory of Claude Code plugins. Add this
   repository as a marketplace: `yleilu/figma-agent-bridge`.
3. Install the listed Claude Code plugin, **Figma Bridge**, from the resulting
   entry.
4. Restart or reload the host, so it starts the MCP server.

**Claude Code CLI:**

1. Install Bun. Then open or reopen Claude Code. A session that already runs will
   not see a freshly-installed `bun`.
2. `claude plugin marketplace add yleilu/figma-agent-bridge`
3. `claude plugin install figma-agent-bridge@figma-agent-bridge`
4. Reload or restart the host.

(The same two steps work as in-session slash commands:
`/plugin marketplace add yleilu/figma-agent-bridge`, then
`/plugin install figma-agent-bridge@figma-agent-bridge`.)

Then continue with Figma-side setup below.

### Figma-side setup (route R1)

Once the Claude Code plugin is installed, on either host surface:

1. Ask the agent to run the `figma-setup` skill. The skill materializes the Figma
   plugin and reports the exact path to import.
2. In Figma, import the Figma plugin:
   **Plugins → Development → Import plugin from manifest** → that path.
3. Open the Figma plugin from a Figma design file. It connects on its own.

### R2. Manual / from source — for contributors

Working on this repo directly, or running from a local clone:

1. Clone the repo, then `bun install`.
2. `bun run build:plugin` builds the Figma plugin. Its output is not committed, so
   this step is required.
3. Register the server with your agent host. Point the host at
   `packages/server/src/index.ts` in your clone. Run that script with `bun`. Use
   absolute paths for both the interpreter and the script.
4. In Figma, import the Figma plugin:
   **Plugins → Development → Import plugin from manifest** →
   `packages/figma-plugin/manifest.json` in your clone.
5. Open the Figma plugin from a Figma design file. It connects on its own.

Repo scripts: `bun run test`, `bun run typecheck`, `bun run lint`, `bun run format`.
`bun run verify` runs the CI gate: lint, typecheck, the tests, and the template check.

### R3. Standalone MCP server — any MCP client

For an MCP client that is not Claude Code. Also for a Claude Code user who
registers the server by hand. It delivers the raw tool surface only, with no
skills, agents, or hooks. So it is not equivalent to R1.

1. Point your MCP client's server configuration at the published package's `bin`
   entry. Bun's package runner starts it, at a pinned exact version. The version
   is the tag of a GitHub release without the `v`:

   ```json
   {
     "mcpServers": {
       "figma-bridge": {
         "command": "bunx",
         "args": ["figma-agent-bridge@<version>"]
       }
     }
   }
   ```

   The bundle is built `--target=bun`, so the runner has to be Bun's. A
   Node-based runner such as `npx` cannot run it.

2. Restart the MCP client, so it starts the newly configured server.
3. Download `figma-plugin.zip` from this repository's GitHub release, at the same
   version you pinned. The server and the Figma plugin move in lockstep.
4. Unzip it into a directory you own and intend to keep. Figma stores the path it
   imported from. So if you move or remove that directory later, the import
   breaks.
5. In Figma, import the Figma plugin:
   **Plugins → Development → Import plugin from manifest** → the `manifest.json`
   at the root of what you unzipped.
6. Open the Figma plugin from a Figma design file. It connects on its own.

To remove it, remove the step-1 entry from your MCP client's configuration. Also
remove **Agent Bridge** from Figma's plugins-in-development list. Also remove the
directory you unzipped into. Nothing else was placed on disk. The package runner
downloaded the server.

### Not a route: Figma's own plugin marketplace

The Figma plugin always arrives by manifest import. That is the step above on
every route. This project is not published to Figma's marketplace, org-private or
public. Neither one is offered. See
[docs/specs/dev-ops.md](docs/specs/dev-ops.md) §3.8 (F4/F5).

## Troubleshooting

- The agent has the skills but cannot call any Figma tools. You are on Claude
  Desktop's regular chat surface. That surface loads the skills, but it does not
  guarantee that the MCP tools are bridged. Switch to Desktop's Code surface.
- `bun` is not found right after you install it. A session keeps the PATH it
  started with. Install Bun before you open the agent host. Or fully quit the host
  and reopen it. A reload of the Claude Code plugin alone is not enough.
- The Figma plugin does not appear after you import the manifest. It appears in a
  Figma design file only. The manifest excludes FigJam, Slides, and Dev Mode.
- Everything installed, but the Figma panel never connects. The server attaches to
  whatever already listens on its port, rather than always starting fresh. That
  port is `18080`, loopback only. A stale or unrelated process that already holds
  that port silently satisfies the check. Free port `18080`. Quit
  whatever uses that port, or restart your machine. Then try again.

## Status

Releases ship on npm and on this repository's
[releases page](https://github.com/yleilu/figma-agent-bridge/releases). The version
uses semver, shifted down one level:

- A release that breaks compatibility raises the minor version.
- A patch release breaks nothing.
- A major release marks a milestone. It has no compatibility meaning.

The server and the Figma plugin must have the same major and minor version. On a
difference, each tool call fails with an error that names the mismatch. See
[docs/specs/dev-ops.md](docs/specs/dev-ops.md) §6.5 and
[docs/specs/version-handshake.md](docs/specs/version-handshake.md).

## Acknowledgments

Structure and approach inspired by
[grab/cursor-talk-to-figma-mcp](https://github.com/grab/cursor-talk-to-figma-mcp).

## License

MIT. See [LICENSE](LICENSE).
