---
name: figma-bridge-prefs/review-standards
description: >-
  Load when reviewing — the house scale, tokens, ramp, and stricter naming
  standard the reviewer measures a design against.
---

# Review standards

The concrete standards the figma-reviewer measures against when this skill is installed.
These standards add stricter house checks on top of the reviewer's floor.

## House scale (measure against these)

- **Spacing:** 4, 8, 12, 16, 24, 32, 48, 64 (px). Flag spacing off this scale.
- **Type ramp:** 12, 14, 16, 20, 24, 32 (px). Flag type off this ramp. These two lists
  are mirrors of `house-style.md` §Concrete values. The builder reads that copy. Edit
  both together.

## Icon standard

- A glyph sits centered in its icon frame. Flag a glyph whose bounds are not centered in
  the box. Allow the house optical-centering tolerance, ±1px. An off-center glyph
  propagates through every instance of the icon, so measure it on the masters.

## Naming standard (stricter than the floor)

- Components must use the `/` taxonomy (e.g. `Button/Primary`). Flag a component master
  without it.
- Descriptive PascalCase / Title-Case. Flag opaque names beyond the shipped
  blank/default-name floor.

## Accessibility standard (WCAG AA — the shipped default; edit to taste)

Your editable accessibility standard. The reviewer measures contrast, text size, and
touch-target size against these when this skill is installed. Without this skill,
accessibility is unchecked. The reviewer asserts no threshold of its own.

- **Contrast (WCAG AA):** normal text ≥ 4.5:1. Large text ≥ 3:1 (≥ 18 pt, or ≥ 14 pt
  bold). UI components and graphical objects ≥ 3:1.
- **Minimum text size:** body / label text ≥ 11 px. Below 9 px is unreadable at standard
  density.
- **Touch-target size:** interactive elements ≥ 44 × 44 pt. In a compact or dense
  layout, ≥ 24 × 24 pt.

## Responsive standards

- Probe each text-bearing master at the breakpoint widths in the house style. The
  default widths are 390 / 768 / 1200 / 1440. Any escape is a blocker.
- Flag a text-bearing master without a min/max contract.
- Flag body text whose line exceeds the measure cap. The default cap is 420 px at 14 px.

## The reviewer's floor (non-overridable)

The reviewer's floor is fixed. It applies regardless of these house checks:
destructive-op safety, and export + read-back verification. A house standard only ever
adds stricter checks on top. It never changes the floor. Accessibility is not part of
this floor. Accessibility is the editable standard above.
