---
title: Branding — Mark, Assets & Naming
created: 2026-07-26T21:02:54+08:00
tags:
  - spec
  - figma-bridge
  - branding
  - naming
type: spec
related:
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/specs/claude-plugin]]"
  - "[[figma-bridge/docs/specs/dev-ops]]"
---

# Branding — Mark, Assets & Naming

## Requirements

### Purpose
This spec obeys [[figma-bridge/docs/principles|the principles]]. It is the source of truth for the
brand mark, for the asset set that comes from the mark, and for the name that the project carries
on each surface.

### Intent
1. The brand mark must be a bridge: one closed path in terracotta `#D97757`.
2. The mark must be transparent by default, so that it shows correctly on a light surface and on a
   dark surface. Only a square tile can carry a solid background.
3. Each brand asset must come from one source file, so that no asset and no consumer can drift
   from the mark.
4. Each built asset must be in the repository, so that no consumer needs a build step to use the
   mark.
5. The generator must never write a transparent asset that still carries a white background. When
   it cannot build a correct asset, it must fail and write no output.
6. The mark must appear in the root README, in the README of the Claude Code plugin, and as the
   icon of the published Figma plugin listing.
7. The Figma plugin UI must never render the mark.
8. Each component must carry its own display name: `Agent Bridge` for the Figma plugin and
   `Figma Bridge` for the Claude Code plugin. In prose, the project is `Figma Agent Bridge`.
9. A doc must name a component by the display name of that component, also when the doc belongs
   to the other host.
10. Each machine-read name must use the identifier `figma-agent-bridge`.

## Design

### 1. The mark

Serves intents 1 and 2.

The mark is a **bridge**. It is one closed path in terracotta `#D97757`.

- Transparent is the default. The mark carries no background. It therefore composes onto a
  light surface and a dark surface alike.
- A solid background is a variant, for square tiles only. A host that crops an app icon to a
  rounded container would dissolve a transparent mark into the content behind it.

*Why:* the mark is seen on a dark surface as often as on a light one. Transparent is therefore the
safe default. The tile is an explicit opt-in, so a white box never appears by accident.

### 2. Assets

Serves intents 3, 4 and 5.

`@figma-agent-bridge/branding` holds the mark. One source file is the input. `bun run generate`
builds every other asset from that source file. Every built asset is committed, so nothing needs
a build step to use the mark.

| Asset | What it is |
| --- | --- |
| `assets/logo-on-white.svg` | The source, as exported from Figma — bridge on a white background. |
| `assets/logo.svg` | Transparent default, derived by stripping the background. |
| `assets/logo-{16…1024}.png` | Transparent raster ladder. |
| `assets/icon-{128,256,512}.png` | Solid white tiles. |
| `assets/figma-cover-1920x1080.png` | Placeholder cover art, 16:9. |
| `src/logo.generated.ts` | The SVG strings, path geometry, and viewBox, for code that renders the mark inline. |
| `src/index.ts` | `BRAND` tokens (name, colour, background), sizes, and data-URI helpers. |

The generator fails and writes no output when it cannot strip the background. It also fails when
it cannot extract the geometry. A "transparent" asset that still carries a white background is the
one failure worth guarding. The generator is deterministic, so a stale committed asset appears as
a diff.

A consumer reads geometry and colour from the built module. A consumer never reads a copied path
or a restated hex. A hand edit of a built asset is a defect. Change the source file. Then build
the assets again.

### 3. Where the mark is used

Serves intents 6 and 7.

- **README files.** The root README and the Claude Code plugin's README use the transparent mark.
- **The Figma plugin listing.** The published listing uses a 128×128 solid tile as the icon. The
  cover is optional. The Figma plugin manifest format has no icon field, so the publish flow
  uploads the icon instead of building it.

The Claude Code plugin manifest format and the marketplace manifest format have no icon field
either. There the mark appears only in the README, and the display name (§4) carries the rest.

The Figma plugin UI does not render the mark. Figma's own chrome already renders the Figma plugin
icon and name directly above the iframe. A mark inside the UI would restate both one row below.

### 4. Naming

Serves intents 8, 9 and 10.

Principle 4's "one canonical name" governs the agent-facing tool surface. It does not govern a product name.
The two never overlap.

The project ships two components. One component goes into Figma. The other goes into Claude Code.
Each name says what its component reaches from where the user stands. The project itself is neither
component, and it keeps its own name.

| Form | Value | Names |
| --- | --- | --- |
| Figma display name | `Agent Bridge` | The **Figma plugin** — manifest name, window title, published listing. |
| Claude display name | `Figma Bridge` | The **Claude Code plugin** — `displayName`, marketplace entry, README title. |
| Project name | `Figma Agent Bridge` | The **project as a whole**, in prose — this repository, the docs, the specs. |
| Identifier | `figma-agent-bridge` | Every machine-read name, where a display name would be invalid. |

In the repository and its docs, the project is `Figma Agent Bridge` in prose. It is
`figma-agent-bridge` in identifier form. Either form reads correctly. The choice depends on
whether the surrounding text is prose or code. Each of the two components holds its own host
display name. Those names apply to nothing else.

The component decides the name, not the doc. A Claude-facing doc that tells the user to open the
Figma plugin still calls it `Agent Bridge`. The user searches Figma's menu for that name. A
cross-host instruction uses both names, each for its own component.

*Why two:* inside Figma the user knows they are in Figma, so `Agent Bridge` is the informative
half. Inside Claude, where many capabilities compete, `Figma Bridge` says which one reaches Figma.

The identifier applies wherever a value is parsed, keyed, or namespaced rather than read. It
covers the root package name, the Claude Code plugin's `name`, and the marketplace `name`. It also
covers the MCP server key, the `@figma-agent-bridge/*` scope, and the repository. The root package
name is also the MCP server name that prefixes every tool. The identifier already scopes
every skill and agent in its address (`figma-agent-bridge:<slug>`). A slug therefore carries only
its role.

## Acceptance criteria

Run each command from the repository root.

- [ ] `(cd packages/branding && bun run generate) && git diff --exit-code -- packages/branding/assets packages/branding/src/logo.generated.ts` exits 0 (intents 3 and 4).
- [ ] `! grep -q 'fill="white"' packages/branding/assets/logo.svg` exits 0 (intents 2 and 5).
- [ ] A generator run on a source file with no white `<rect>` exits with a non-zero code and changes no file under `packages/branding/assets/` (intent 5).
- [ ] `grep -q 'packages/branding/assets/logo' README.md && grep -q 'packages/branding/assets/logo' plugin/README.md` exits 0 (intent 6).
- [ ] `grep -rq '@figma-agent-bridge/branding' packages/figma-plugin/src` exits 1 (intent 7).
- [ ] `jq -r .name packages/figma-plugin/manifest.json` prints `Agent Bridge` (intent 8).
- [ ] `jq -r .displayName plugin/.claude-plugin/plugin.json` prints `Figma Bridge` (intent 8).
- [ ] `jq -r .name package.json plugin/.claude-plugin/plugin.json .claude-plugin/marketplace.json` prints `figma-agent-bridge` three times (intent 10).
