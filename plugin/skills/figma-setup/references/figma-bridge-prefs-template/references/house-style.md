---
name: figma-bridge-prefs/house-style
description: >-
  Load when building or editing — this user's strict design-system-first /
  component-first / everything-responsive level and concrete tokens, scale,
  ramp, naming, file organization, accessibility affordances, and
  data-display conventions.
---

# House style

The strict level of the professional practices, plus this user's concrete values. Edit
these to match your team. They only ever make the build stricter, never below the
shipped floor.

## Design-system-first (strict / proactive)

- Always establish tokens and styles first, even for a one-off.
- Never place a raw value that could be a token.
- Bind every colour, spacing, and type value to a variable or style.

## Component-first (strict)

- Everything placed on a page is an instance. Author in components. Compose pages from
  instances only. A block gets its states at authoring time. Those states are responsive
  sizes and variants. You then swap page content by changing variants, never by editing
  the page.
- Any element used twice or more must be a component.
- Prefer variants over duplicated components.
- Never detach an instance.
- Name components by role.

## Everything responsive (strict)

- Every component survives any width its parent gives it. There are no exceptions beyond
  intrinsic art.
- Every text-bearing master carries a min/max width contract.
- Text measure cap: 420 px at 14 px body. Scale it with the ramp.
- Breakpoint widths: 390 / 768 / 1200 / 1440. Edit them to taste.
- A bar that has lesser actions shows only its essentials plus one `⋯` overflow menu, at
  every width. Figma cannot switch a bar's look by width. Figma has no container queries
  and no automatic variant switching. So the collapse is not an event: the `⋯` menu
  always holds the lesser actions. Never overhang. Never clip. Never wrap taller. A bar
  stays one line. The most important control and the identity mark stay outside the
  menu. A bar with no lesser actions carries no `⋯`.
- The page holds the page title, in a page header block at the top of the body. That
  block is free to wrap. The top bar holds header items only: identity, account, and
  network state. The top bar stays pinned to the top on scroll.
- A two-column row splits by fraction (`1fr 2fr`, the narrower third to the text), never
  by measuring content. Content length is unknown.

## Concrete values

- **Spacing scale:** 4, 8, 12, 16, 24, 32, 48, 64 (px).
- **Type ramp:** 12, 14, 16, 20, 24, 32 (px). `review-standards.md` mirrors the scale and
  the ramp. The reviewer measures against its copy. Edit both together.
- **Corner radius:** 4, 8, 12, 9999 (pill).
- **Token starter set (colour roles):** `bg`, `surface`, `text`, `text-muted`,
  `primary`, `primary-contrast`, `border`.

## Accessibility

- Status and sentiment carry a non-colour affordance. Use a sign, an arrow, an icon, or
  a shape alongside the hue. Never use hue alone. Up-green / down-red says nothing in
  greyscale and nothing to a red-green-blind reader.
- This file does not set contrast ratios. `references/review-standards.md` carries them.
  The default is WCAG AA.

## Data display

- A zero or neutral delta renders muted: no arrow, no `+`. Keep the sentiment colours
  and the arrow for real movement, so a flat number reads as flat at a glance.

## Icons (Material-derived defaults; edit to taste)

- **Family:** 16 / 20 / 24 / 32 px. Home size 24.
- **Live area:** 20×20 inside the 24 box, with a 2px inviolable rim.
- **Stroke:** 2 at 24, round caps, 2px silhouette corner radius.
- **Ink coverage:** ≈80% of the box.
- **Keylines:** square 18 · circle 20 · portrait 16×20 · landscape 20×16.

## Naming convention

- Descriptive PascalCase / Title-Case names.
- Component `/` taxonomy (e.g. `Button/Primary`).
- Semantic names for structural text nodes.

## File organization

- **Design-system page:** `🧩 Design System`. It holds every shared master, style, and
  token demo. A master that exactly one screen consumes stays beside that screen (the
  skill's scope rule), not here.
- One page per screen or flow, named for the screen (`Dashboard`, `Checkout`). The
  blocks that screen alone consumes sit beside it.
- No standing extra pages: no scratch page, no archive page. A build creates only the
  design-system page and the screen pages.
- DS sections stack in ONE page-root auto-layout wrapper (V, gap 100). Growth then
  reflows instead of colliding with a neighbor section.
- **Master grid:** masters laid out left to right with 100 px gutters, grouped by family.
  All `Button/*` masters are on one row, and all `Card/*` masters on the next.
- Page names follow the naming convention above. No page keeps a Figma default.
