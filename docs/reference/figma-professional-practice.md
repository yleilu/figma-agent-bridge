---
title: Modern Professional Figma Practice
created: 2026-06-23T14:00:00+08:00
tags:
  - reference
  - figma-bridge
  - figma-practice
  - design-system
type: reference
related:
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/specs/tool-surface]]"
  - "[[figma-bridge/docs/specs/expression-formats]]"
---

# Modern Professional Figma Practice

> Reference for **principle 12** (the tool surface makes this workflow effortless) and
> for the plugin layer, which prefers it (principle 14). This doc is descriptive, not normative.
> It records how professionals build in Figma so both layers can target it.

## Why this matters

An AI agent, left to its defaults, builds like HTML. It pins plain frames at absolute
x/y. It copy-pastes shapes per state. It hard-codes colors and sizes as literals. A modern
professional Figma user builds the opposite way: reusable, token-bound, rule-based
structure. The gap between the two is the difference in output. One output looks generated.
The other looks like real design work, and it survives editing, theming, and dev handoff.

The professional workflow rests on three pillars. For each: what pros do, the naive
contrast, what the tool layer must make effortless (principle 12), and what the plugin layer
should prefer (principle 14).

---

## 1. Auto-layout, not coordinates

Pros treat auto-layout as the default container. Auto-layout is Figma's Flexbox/Grid. A
frame declares flow, padding, gap, alignment, and per-child sizing. The layout solves
itself. Absolute positioning ("Ignore auto layout" in UI3) is the rare opt-out for
overlays/badges/floating elements. Pros almost never use it inside content.

**Practices**
- Wrap virtually every group (button, card, row, list, screen) in auto-layout. Build by nesting auto-layout frames. Each frame holds its own rules.
- **Per-axis sizing, Hug / Fill / Fixed:** set width and height independently. A button hugs its label. An input fills the row. A card has a fixed height. This replaces resize-constraint thinking. It is the core responsive skill.
- **Min/Max clamps** on Fill/Hug for fluid-but-bounded behavior (max line-length, min button width).
- **Padding** uniform / per-axis / per-side. **Gap** as a number or Auto (space-between).
- **Alignment** on both axes (9-point). **Wrap** for reflowing card/chip grids.
- **Absolute** only for overlays, positioned with constraints relative to parent (+ canvas stacking order).

**Naive contrast:** pins everything at x/y and re-nudges on every content change → brittle, non-responsive, wrong CSS on handoff.

Tool must make effortless (principle 12): set `layoutMode` (+ wrap) as the natural default for any container. Set per-axis `HUG|FILL|FIXED` + min/max. Set per-side padding + `gap`/`AUTO`. Set both alignment axes. Take all of these in one call. Create a nested tree cheaply. Give an explicit per-child `ABSOLUTE` opt-out. Discourage raw x/y on auto-layout children. Use a no-op and a warning.
Plugin layer prefers (principle 14): use auto-layout first. Use absolute only for true overlays.

---

## 2. Compose from components (variants + properties)

Pros build from reusable components. A main component is the single source of truth.
Instances inherit, and one edit propagates. Pros encode variation as properties, not
duplicated layouts.

**Practices**
- **Compose, never redraw:** place instances. Never copy-paste raw shapes. A copy-paste breaks inheritance and causes drift.
- **One named property per axis of change:** `Type`, `Size` and `State` as separate variant properties, never a combined `Style=PrimaryLarge`. Orthogonal props mix-and-match and read like real code.
- **Variants for states/types, component properties for the rest.** **Boolean** (toggle layer visibility), **text** (editable strings) and **instance-swap** (swappable nested component) express variation without multiplying variants.
- Avoid variant explosion (size×type×state×icon) via nested instances + instance-swap, or a hidden base component all variants reference.
- Expose nested properties to the parent so a consumer configures everything from one instance.
- **Slots** (GA, with min/max + restrictions) for open/freeform content areas (card/modal body) where instance-swap is too rigid.
- **Set instance props without detaching:** flip a boolean, switch a variant, edit text, swap a nested instance. Overrides survive variant switching.
- **Naming/organization:** use a slash hierarchy (`Button/Primary`) for Asset-panel folders. Use meaningful variant values. Write component descriptions. Publish to a team library.

**Naive contrast:** duplicates whole layouts per state, detaches to edit → unmaintainable, no shared library.

Tool must make effortless (principle 12): create-component and combine-as-variants as single calls. Add or edit all four property types (variant/boolean/text/instance-swap), including defaults and preferred values. Set instance properties without detaching. This is the most common authoring action. Expose nested props to the parent. Make base/nested composition easy. Cover the full slot lifecycle: define, guardrails and fill, with graceful fallback. Give reads that report variant props, component props, and current overrides. Warn on variant-permutation explosion.
Plugin layer prefers (principle 14): componentize repeated UI. Choose variant vs property vs slot by intent. Keep one property per axis.

---

## 3. Bind to tokens, not literals

Pros treat values as named decisions. They build a layered token system with **Figma
Variables** (Color/Number/String/Boolean: aliasing, modes, scopes, code-syntax). They also
use **Styles** where variables can't reach (composite effects, gradients, text/grid).

**Practices**
- **Three tiers in separate collections:** **Primitives** → **Semantic/alias** → optional **Component** tokens. Primitives hold the raw palette and scale. They are never applied, and they stay hidden from publishing. Semantic/alias tokens are role-named (`text-secondary`, `surface-brand`, `gap-section`), and they hold the modes. Each tier aliases the one below.
- **Bind designs to semantic tokens only:** never primitives or raw values. A rebrand/theme becomes a value reassignment, not a redesign.
- **Modes** (light/dark, density, brand) are parallel value sets of the same token names, applied at frame level.
- Name by role, not appearance (`text-secondary`, not `gray-text`).
- **Bind layout numbers too:** padding, gap, radius, stroke and sizing bind to a Number spacing scale, not just colors.
- **Scopes** restrict where a token appears (a gap token won't show in corner-radius).
- **Styles** for composite effects / gradients / type / grid. **Variables** for everything tokenizable. Plan for code export (DTCG / Tokens Studio) so engineering shares the names.

**Naive contrast:** hard-codes hex/px on each node, names by hue, duplicates files for dark mode → drift no theme switch can fix.

Tool must make effortless (principle 12): create variables, collections and modes as first-class ops. Set any property by variable binding (by name/id). Keep raw literals the exception. Alias in one op. Set per-mode values atomically. Scope a variable at creation. Give reads that report bound-vs-hardcoded and the token/tier. Discover existing collections, modes and tokens. Reuse them, and do not duplicate them. Re-bind in bulk for normalization. Make the variable-vs-style routing clear.
Plugin layer prefers (principle 14): bind to semantic tokens. Build or reuse a token system. Never hard-code values. Tokenize spacing and type, not just color.

---

## Sources

Figma Learn: *Guide to auto layout* and *Auto-layout fundamentals*. *Component properties* /
*Create and use variants* / *Slots*. *Variables* and *Modes* guides. Design-system practice
2024–2026 (three-tier token architecture, one-property-per-axis, auto-layout-first). Captured
2026-06-23 via web research.
