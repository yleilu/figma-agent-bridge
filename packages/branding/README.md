---
title: '@figma-agent-bridge/branding'
created: 2026-07-19T20:40:00+08:00
tags:
  - doc
  - figma-bridge
  - branding
type: doc
---

# @figma-agent-bridge/branding

This package is the single source of truth for the brand mark of Figma Agent
Bridge. The mark is a terracotta (`#D97757`) bridge. The package holds source
only and has no build. It is consumed as TypeScript.

## Source of truth

`assets/logo-on-white.svg` is the raw Figma export. It shows the bridge on
white. Every other file is generated from it. Never edit a generated file by
hand.

Regenerate after you change the source:

    bun run generate

The command writes the transparent default (`assets/logo.svg`), the PNG ladders,
and `src/logo.generated.ts`.

## Default is transparent

- `LOGO_SVG`, `assets/logo.svg` and `assets/logo-*.png`: the transparent default.
- `LOGO_ON_WHITE_SVG` and `assets/icon-*.png`: a white full-bleed tile for a
  placement that needs a solid background behind the bare symbol.

## Exports

| Export                               | Use                                        |
| ------------------------------------ | ------------------------------------------ |
| `LOGO_SVG` / `LOGO_ON_WHITE_SVG`     | Raw SVG strings (README embeds, data URIs) |
| `LOGO_PATH` / `LOGO_VIEWBOX`         | Path geometry for inline React `<svg>`     |
| `logoDataUri` / `logoOnWhiteDataUri` | `data:image/svg+xml` URIs                  |
| `BRAND`                              | `{ name, color, bg }` tokens               |
| `ICON_SIZES`                         | The generated transparent PNG sizes        |

## Assets

| File                               | Size      | Use                                   |
| ---------------------------------- | --------- | ------------------------------------- |
| `assets/logo.svg`                  | vector    | Transparent default                   |
| `assets/logo-{16..1024}.png`       | 16–1024   | Transparent raster ladder             |
| `assets/icon-{128,256,512}.png`    | 128–512   | White tile                            |
| `assets/figma-cover-1920x1080.png` | 1920×1080 | Placeholder cover (redesign in Figma) |

## Publishing the Figma plugin icon

Figma's `manifest.json` has no icon field. Upload `assets/icon-128.png` in the
Figma plugin's **Publish** dialog. The image is 128×128 and has a solid
background, per Figma's rounded-crop guidance. Optional cover:
`assets/figma-cover-1920x1080.png` (16:9).
