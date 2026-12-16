---
title: Live Verification Guide
created: 2026-06-26T22:00:00+08:00
tags:
  - figma-bridge
  - verification
  - testing
type: guide
related:
  - '[[figma-bridge/docs/specs/tool-surface]]'
  - '[[figma-bridge/docs/principles]]'
---

# Live Verification

The whole automated test suite is **mock-plugin-over-real-relay**. The suite runs
headless. The e2e tests drive a faithful mock of the Figma plugin, so the tests
need no Figma. CI stays green without a GUI. That proves the mechanics of every
tool, but the suite cannot prove the real-API behaviors the mock only models.
Those behaviors are a true variables round-trip, real paint binding,
`loadFontAsync`, real PNG bytes, `createImageAsync` over the network, and real
boolean geometry.

This guide is the **LIVE twin**. The user first loads the real Figma plugin into
Figma and clicks Connect. Then the harness in
`packages/server/src/verify-live.ts` drives the real Figma plugin through the
same server tool handlers. The harness checks the documented contract from
[[figma-bridge/docs/specs/tool-surface|the tool-surface spec]]. The harness
exports PNGs, so an agent can check them visually. The harness removes every
node it creates.

> [!important] The Figma plugin in the desktop app cannot run headless
> The user loads and connects the Figma plugin. That step needs the GUI.
> The harness fails fast with a clear message when no Figma plugin is connected.
> The headless VM install-check covers the build/relay/test flow. This guide
> covers the live Figma plugin on a dev Mac.

## Connect & data flow

```mermaid
flowchart TB
    subgraph Human["Manual setup"]
        direction LR
        Build[Build plugin] ~~~ Import[Import manifest] ~~~ Conn[Click Connect]
    end
    subgraph Live["Live run"]
        direction LR
        Harness[verify-live] --> Handlers[Tool handlers]
        Handlers --> Client[Figma client]
    end
    subgraph Wire["Transport"]
        direction LR
        Relay[Relay WS] --> Plugin[Real plugin]
    end
    Human --> Live
    Client --> Relay
    Plugin --> Canvas[Figma canvas]
```

**Flow details**:

- **Manual setup**: the user builds the Figma plugin, imports it from the
  manifest, runs it, and clicks Connect. The Figma plugin registers a
  **channel** on the relay.
- **Live run**: `verify-live` joins that channel with the same `FigmaClient` the
  MCP server uses. Then `verify-live` runs the `CHECK_LIST` through the real
  tool handlers.
- **Transport**: each handler sends a command over the relay WebSocket to the
  Figma plugin. The Figma plugin mutates the real canvas and replies. PNGs are
  exported back for a visual check.

## One-time setup

1. **Build the Figma plugin.**
   ```sh
   cd packages/figma-plugin && bun run build
   ```
2. **Import from manifest.** In the Figma desktop app, run
   `Plugins → Development → Import plugin from manifest…`. Then pick
   `packages/figma-plugin/manifest.json`.
3. **Run the Figma plugin and Connect.** Open any Figma file. Run
   `Plugins → Development → Agent Bridge`. Click Connect in the Figma plugin's
   UI iframe. Copy the channel id it shows.
4. **Restart Claude Code** so the `figma-bridge` MCP server loads. Do this step
   if you want to drive the tools from an agent session as well as the CLI
   harness.
5. **(Agent session) connect tool.** From the agent, call `connect({fileKey})`
   to target a specific file. The call also accepts `fileName`. Choose the file
   from the `available[]` set the call returns. There is no single-plugin
   auto-discover and no channel id. With per-file channels, many Figma plugins
   are connected at once. Principle 3 forbids guessing which file. An unavailable
   target or an ambiguous target returns the available list and asks you to
   choose.

> [!note] networkAccess + GUI-connect caveats
>
> - `create_image(url)` and the `image(url)` paint atom call `createImageAsync`
>   on the main thread. That call needs `networkAccess` in the manifest. The
>   manifest sets it to `{"allowedDomains": ["*"]}`. If a build does not have it,
>   the `create_image(url)` check reports SKIP with that reason. That report is
>   not a false pass.
> - The Figma plugin's UI iframe opens the relay WebSocket itself.
>   `networkAccess` does not cover the UI iframe. It covers only the main-thread
>   `createImageAsync`.
> - Connecting is GUI-only and cannot be automated. The user must click Connect
>   before any live run.

## Running the harness

```sh
# Auto-discover the only connected plugin:
bun run verify:live

# Or target a specific channel:
bun run verify:live -- --channel <id>
```

### Flags

| Flag              | Effect                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------ |
| `--channel <id>`  | Dev harness escape hatch — join this channel directly on the relay. Omit to auto-discover a single connected plugin; with several files open (per-file channels), pass the channel.                                         |
| `--out <dir>`     | Where the harness writes the PNGs and the reports. Default `verify-output/`.                                                  |
| `--keep`          | Do **not** delete the nodes the harness created.                                                             |
| `--screencapture` | macOS: after `set_focus`, shell `screencapture -x` per node so the canvas is grabbed with the nodes in view. |

The relay URL comes from `RELAY_URL` / `PORT`, the same as the server. The
default port is `18080`.

### Output

- The harness reports a per-check PASS / FAIL / SKIP table on stdout, grouped by
  tier.
- `verify-output/report.json` holds the machine-readable result, the tool
  coverage and the cleanup summary.
- `verify-output/report.md` holds a short human report.
- `verify-output/<id>.png` holds the exported PNG of each check that named an
  export target.
- **Exit code** is non-zero when any Tier-1 or Tier-2 check FAILS. A SKIP is
  honest and never a FAIL. For example, a check needs a library, or a check
  needs networkAccess.

## The tick-off checklist

This is the same contract the harness checks. The user can also run this list by
hand. An agent in a connected session can run it too. The user or the agent
issues the listed tool calls and checks the expected result. The harness ids
(`T1.a`, …) match `packages/server/src/verify-checks.ts`.

### Tier 1 — real-API behaviors the mock can't prove

- [ ] **T1.a: variables round-trip.** Call `create_variables` with a collection,
      `Light`/`Dark` modes, and a COLOR var with `scopes`, `codeSyntax` and
      `hiddenFromPublishing`. Then `get_variables` shows the collection and the
      var with those fields. Then `update_variables` runs the mode lifecycle
      (`addModes`/`renameModes`). Then call `get_variables` again.
      _Expect:_ a `collectionId` returned. Both reads list the collection. No
      error.
- [ ] **T1.b: bind_variable on fills.** Call `create_variables` with COLOR. Then
      `create_node`(FRAME). Then `bind_variable(nodeId, variableId, 'fills')`.
      Then `get_node`.
      _Expect:_ the bind returns without error. `get_node` round-trips. On a build
      with paint binding available, the fill renders as a `var(...)` atom.
- [ ] **T1.b2: inline wrapper binds on write.** Call `create_node`(FRAME,
      `fills:['var(<color>)#<hex>']`). Then `get_node`. Then `update_node` with a
      second `var()` fill. Then `create_tree` with a wrapped child fill. Then TEXT
      with `style(<text style>)font(...)`. Then per-corner
      `radius:'var(<num>)[t,r,b,l]'`. Then bogus `var(nope/x)#FF0000`.
      _Expect:_ every resolvable wrapper reads back as its `var(...)`/`style(...)`
      atom. Per-corner applies the tuple unbound with a warning. The bogus name
      applies the literal with a `no variable with that name` warning. Nothing
      aborts.
- [ ] **T1.c: boolean tree + ref-pool.** Call `create_tree` with a
      `BOOLEAN_OPERATION` child of two ELLIPSEs. The tree also holds a
      `{ref:'dot'}` that it uses twice from the ref-pool.
      _Expect:_ a root id and `totalNodes` that reflects the realized
      (ref-expanded) tree.
- [ ] **T1.d: status live context.** Call `status`.
      _Expect:_ `connected: true`. `currentPage` / `viewport` / `selection` are
      populated. The values are best-effort. `status` degrades and never throws.
- [ ] **T1.e: annotations/reactions degrade.** Call `get_annotations(nodeId)` and
      `get_reactions(nodeId)`.
      _Expect:_ both return a Rule-A list envelope and do not crash. When the API
      is gated, both carry `warnings[]`. Neither returns an `Error:` reply.
- [ ] **T1.f: TEXT + text style.** Call `create_node`(TEXT) with a `font(...)`
      atom. Then call `create_styles` for a `text` style.
      _Expect:_ both succeed. This result proves `loadFontAsync`. No per-entry
      errors.
- [ ] **T1.g: export PNG bytes.** Call `create_node`(FRAME). Then
      `export(nodeId, PNG)`.
      _Expect:_ an `image` content item whose base64 decodes to > 0 bytes.
- [ ] **T1.h: create_image(url).** Call `create_image({url})`.
      _Expect:_ a `hash`. If it degrades with no hash and with warnings, the
      harness reports SKIP. The SKIP names a likely-missing `networkAccess` or no
      network. The SKIP is not a pass.

### Tier 2 — round-trip on real nodes

- [ ] **T2.a: get → update → get.** Call `create_node`(FRAME). Then `get_node`.
      Then `update_node` with a name and an opacity. Then `get_node`.
      _Expect:_ both reads succeed. The patch applies. The read round-trips into
      write form.
- [ ] **T2.b: set_instance ↔ get_node.** Call
      `search({match:{type:'INSTANCE'}})`. Then `set_instance`. Then `get_node`.
      _Expect:_ the pair round-trips on an instance the search returns. If the
      document has no INSTANCE node, the harness reports SKIP with a reason.
- [ ] **T2.c: get_components ↔ update_component.** Call `create_node`(FRAME).
      Then `create_component` to promote it. Then `update_component` to add a
      TEXT property and a description. Then `get_components`.
      _Expect:_ a promoted component id. The added property is present. The
      re-read is ok.

### Tier 3 — smoke (one happy-path call per remaining tool)

- [ ] **T3.reads**: `inspect`, `get_nodes`, `list_pages`, `get_selection`,
      `get_styles`, `list_fonts`, `get_plugin_data` and `search` all return
      without error.
- [ ] **T3.structure**: `create_tree`, `clone_node`, `set_focus`,
      `set_selection`, `reorder_children`, `boolean_op`, `flatten` and
      `reparent_node` all return without error.
- [ ] **T3.pages**: call `create_page`. Then `duplicate_page`. Then
      `set_current_page`, which restores the original current page. The scratch
      pages stay for the user to remove by hand. There is no `delete_page` tool.
- [ ] **T3.svg**: call `create_from_svg`. The harness reports SKIP if the build
      needs a non-empty `parentId`.
- [ ] **T3.styles**: call `create_styles`(paint). Then `apply_style`. Then
      `update_styles`.
- [ ] **T3.metadata**: call `set_plugin_data`, `set_reactions` and
      `set_annotations`. The gated ones degrade with warnings and never return an
      error.
- [ ] **T3.batch**: call `batch` with two `update_node` ops over created frames.
      All of them are ok.
- [ ] **T3.combine-swap**: call `create_component` twice. Then
      `combine_variants`. `swap_component` remote is a SKIP by design. It needs a
      published library.

> [!note] Coverage
> The check list touches every facade tool. The coverage denominator is
> `ALL_TOOLS` in `packages/server/src/verify-checks.ts`, and
> [[figma-bridge/docs/specs/tool-surface|tool-surface.md]] is authoritative for
> the count. The harness connect step touches `connect`. The cleanup touches
> `delete_node`. The non-facade meta-tools are out of scope here. The deliberate
> SKIPs are `swap_component` remote and `create_image(url)`. `swap_component`
> remote needs a library. `create_image(url)` needs `networkAccess` and network.
> The harness reports both SKIPs honestly and never false-passes them.

## Capstone — build a small dashboard

The checks prove each tool in isolation. The real test of the tool surface is
composition. In a connected session, build a small dashboard with a design
system behind it.

1. `create_variables`: a brand collection with `Light`/`Dark` modes, color tiers
   and a radius scale.
2. `create_styles`: a text style for headings, a paint style for surfaces.
3. `create_tree`: a dashboard frame with a header, a row of metric cards and a
   chart placeholder. Reuse a card through the ref-pool.
4. `bind_variable` / `apply_style`: bind or apply the tokens to the cards' fills
   and text.
5. `create_component` + `combine_variants`: promote the card to a component with
   a `State` variant axis.
6. `bind_variable` frame-mode switch: change the dashboard frame to `Dark`. Check
   that the tokens cascade.
7. `export(PNG)`: export the result and check it visually.

If that build has no per-step friction and the exported PNG looks right, the
tool surface does its job end-to-end.
