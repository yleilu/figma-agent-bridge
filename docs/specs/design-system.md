---
title: "Plugin UI Design System"
created: 2026-07-18T22:10:00+08:00
tags:
  - figma-bridge
  - specs
  - plugin-ui
  - design-system
  - tailwind
type: spec
related:
  - "[[figma-bridge/docs/specs/status-monitor]]"
  - "[[figma-bridge/docs/specs/claude-plugin]]"
  - "[[figma-bridge/docs/principles]]"
---

# Plugin UI Design System

## Requirements

### Purpose
This spec is the single source of truth for how the iframe UI of the Figma plugin looks. It covers
tokens, type, spacing, radius, motion and interaction.

### Intent
1. The UI of the Figma plugin must match native Figma UI as closely as possible, so that the panel
   reads as part of Figma and not as a generic web widget.
2. Every color of the UI must come from the `--figma-color-*` variables that Figma injects, so that
   the UI follows a live change of the app theme, in light and in dark. The UI never hard-codes a
   hex.
3. A status dot must read as a saturated, distinguishable signal in both the light theme and the
   dark theme.
4. Panel motion must use exactly two named springs, defined in one place and never tuned per
   component: one transition spring for each change of state, and one loop spring for each looping
   indicator.
5. The window frame must follow its content 1:1 and have no motion of its own, so that the frame
   never lags its content.
6. Panel motion must never bounce: each panel spring is clamped, so that it stops at its target and
   never overshoots.

## Design

A feature spec such as [[figma-bridge/docs/specs/status-monitor|status-monitor.md]] describes
*behaviour* and references this doc for *style*. A feature spec does not restate a token value.

### Foundation

Serves intent 2.

- **Tailwind v4**, `@theme inline`. The Figma plugin's `index.css` bridges Figma's injected theme
  variables into Tailwind utilities. A component therefore uses a semantic utility, not a
  hard-coded color.
- **Figma theming is on:** `figma.showUI(…, { themeColors: true })`. Figma injects
  `--figma-color-*` CSS variables. It also injects a `figma-light` or `figma-dark` class on
  `<html>`. Figma updates them live when the user flips the app theme. Everything below is
  token-driven, so light and dark are automatic. Never hard-code a hex.

### Color tokens

Serves intents 2 and 3.

Use Figma's `--figma-color-*` variables through the `figma-*` Tailwind utilities. The core set:

| Purpose | Variable |
|---|---|
| Panel bg / recessed / deeper | `--figma-color-bg` · `-bg-secondary` · `-bg-tertiary` |
| Row hover / selected fill | `-bg-hover` · `-bg-selected` |
| Accent (Figma blue) | `-bg-brand` (+ `-hover`/`-pressed`) |
| Status fills | `-bg-success` · `-bg-warning` · `-bg-danger` |
| Text ramp | `-text` · `-text-secondary` · `-text-tertiary` · `-text-disabled` |
| Icon ramp | `-icon` · `-icon-secondary` · `-icon-tertiary` · `-icon-success` · `-icon-warning` · `-icon-danger` |
| Borders | `-border` · `-border-strong` · `-border-selected` |

The `@theme inline` block is a deliberately curated subset, not an exhaustive mirror. A token absent
from that block can be used directly as `var(--figma-color-…)`. The Tailwind mapping is a
convenience, not a gate.

**Semantic status colors**, used by the status monitor's progress dot and elsewhere:

The tokens below are the means to intent 3. A token is not the point in itself. See the
override note.

| Meaning | Token |
|---|---|
| busy / in-progress | amber — `--figma-color-icon-warning` |
| ok / done | green — `--figma-color-icon-success` |
| error / danger | red — `--figma-color-icon-danger` |
| muted row / skeleton / pending | tertiary ramp — `--figma-color-text-tertiary` / `-icon-tertiary` |

> Three of these are overridden, deliberately. Do not "fix" it back.
> Figma injects `--figma-color-icon-{danger,success,warning}` with the muted
> `text-*` value (ramp-400). It does not inject the documented saturated icon
> value (ramp-500), which equals the `bg-*` value. Figma's own light theme defines
> `icon-danger == bg-danger` (`#f24822`) and `!= text-danger`. The dark injection
> collapses `icon` onto `text` (`#fca397`). The tokens as written above therefore
> give grey status dots in the dark theme. That defeats intent 3.
>
> So `packages/figma-plugin/src/index.css` aliases those three to `--figma-color-bg-*`.
> That alias is correct in both themes. For danger it is light `#f24822` and dark
> `#e03e1a`. Neutral, brand, component and selected icons are intentionally muted.
> In both themes `icon == text` for them. Do not add them to the alias list.
>
> Remove the aliases once Figma ships the documented icon values. The token column
> above then becomes literally true again.
> Reference: https://developers.figma.com/docs/plugins/css-variables/

### Typography

Serves intent 1.

- **Font:** Inter, with system fallback: `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto,
  sans-serif`. (Don't rely on Tailwind's default `font-sans`. It resolves to the wrong stack.)
- **Body:** 11px / 16px line-height / weight 400. This is the default and dominant size.
- **Weights:** 400 and 600 only. There is no 500. Emphasis on a label or a section title is 600. It
  is never a heavier weight and never uppercase tracking.
- **One step up:** 12px for the occasional larger line, such as a headline. Never use 14px in the
  Figma plugin chrome.
- **Labels** are 11px body text in a secondary or tertiary color. The 600 weight is optional. Figma
  does not use a small-caps label or a letter-spaced label.
- **Metadata:** 10px tertiary is allowed for *trailing metadata only*, such as a row's relative
  timestamp or a strip's page name. Never use it for a primary label or for body copy.

### Spacing, size, radius

Serves intent 1.

- **Grid:** 4px base. Scale: 4 · 6 · 8 · 12 · 16 · 20 · 24. 8px is the default rhythm. Use 4px for a
  tight gap.
- **Controls:** 24px height for a button and for an input. Panel padding is 8–12px.
- **Radius:** a window or panel is 8px. An input is 4px. A button is 6px. A row does not round. See
  interaction.
- **Section strip:** a full-width 24px context line above a list, such as the status monitor's
  selection bar. A single `-border` bottom hairline separates it. It is square like a row. Panel
  padding applies horizontally. The strip carries no fill of its own beyond the panel background.

### Interaction & row emphasis

Serves intent 1.

Obey Figma's **layers-panel** interaction, not a card or pill style:

- Row emphasis (hover / selected / busy) is a full-width, no-radius fill (`bg-hover` / `bg-secondary`).
  The fill is square and edge-to-edge, so consecutive emphasized rows merge into one continuous
  band. That merge avoids the double-notch seam of two touching rounded fills.
- **Focus:** a 1px inset `border-selected`. Never use a heavy ring or a drop shadow.
- Communicate hover, selected and focus purely through the background swap and the inset border.
  Never add elevation on hover.

### Motion

Serves intents 1, 4, 5 and 6.

Motion is restrained, and it matches Figma's own chrome:

- Springs are the panel's motion system, and there are exactly two of them. Motion is
  physical. It uses react-spring. The spring config is named centrally, and it is never tuned
  per component. There are two configs, because there are two kinds of motion. **One transition
  spring** drives everything that eases from one state to another. That covers row enter and
  exit, the selection bar, and the status-text crossfade. No two elements therefore move at
  subtly different speeds. **One loop spring** drives the looping indicators, such as the busy
  pulse and the typing dots. Its config sets a *tempo* rather than the feel of a change. On the
  transition curve a pulse cycles in ~0.6s and reads as blinking rather than breathing.
- The window frame follows its content 1:1, and nothing animates it separately. The window
  is always exactly the size of what it holds. When content eases, the frame eases with it,
  because the frame is *tracking* the content, not because the frame has motion of its own. A
  spring on the frame chases a target that is still moving. It therefore settles after the
  content does, and it visibly lags. Anything that should ease animates its own height instead.
- Never bouncy: every panel spring is clamped. A spring stops at its target. It does not
  overshoot and swing back. This is a hard rule, not a tuning preference: bounce reads as
  toy-like in Figma chrome. Central clamping enforces the rule, rather than hand-damping in each
  config, so the rule survives a retune. A non-spring micro-state toggle stays `0.1s ease-out`.
- The few looping animations the UI uses stay subtle. They are a busy pulse, a loading or skeleton
  animation, and a "connecting" pulse. Their loops are ≤1.8s, and they are low-contrast.

### Do / don't

Serves intents 1, 2, 4 and 6.

- **Do** drive every color from `--figma-color-*`. **Don't** hard-code a hex. It breaks live
  theming.
- **Do** default text to 11px and weights 400/600. **Don't** use `text-sm`, `text-xs` or 500-medium.
- **Do** use full-width square row fills. **Don't** give a row its own rounded pill. Stacked pills
  seam.
- **Do** use the named springs for panel motion. Keep them clamped. **Don't** hand-roll
  per-component tuning. Don't add visible bounce. Don't put elevation on hover.

## Acceptance criteria

Run each command from the repository root.

- [ ] `grep -rnE '#[0-9a-fA-F]{6}\b' packages/figma-plugin/src --include='*.tsx'` prints nothing (intent 2).
- [ ] `grep -c 'themeColors: true' packages/figma-plugin/src/code.ts` prints `1` or more (intent 2).
- [ ] `grep -cE -- '--color-figma-icon-(danger|success|warning): var\(--figma-color-bg-' packages/figma-plugin/src/index.css` prints `3` (intent 3).
- [ ] `grep -rnE '\b(font-medium|text-sm|text-xs)\b' packages/figma-plugin/src --include='*.tsx'` prints nothing (intent 1).
- [ ] `grep -c 'SpringConfig = {' packages/figma-plugin/src/springs.ts` prints `2` (intent 4).
- [ ] `grep -rnE '(tension|friction):' packages/figma-plugin/src --include='*.ts' --include='*.tsx' | grep -v 'springs.ts'` prints nothing (intent 4).
- [ ] `grep -c 'useSpring' packages/figma-plugin/src/hooks/useWindowResize.ts` prints `0` (intent 5).
- [ ] `grep -c '\.\.\.CLAMPED' packages/figma-plugin/src/springs.ts` prints `2`, the count of spring configs (intent 6).
