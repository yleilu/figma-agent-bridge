---
title: "docs/ — what lives where, and where a new finding goes"
created: 2026-08-05T00:00:00+08:00
tags:
  - figma-bridge
  - docs
  - index
type: reference
---

# docs/ — what lives where

Read this before you write into `docs/`. Every doc here has one job. The commonest way this
tree rots is a finding filed in the wrong place. Examples: a bug parked in the TBD list, a
design question buried in a spec, a status note aging inside a timeless doc.

## The truth hierarchy

Four layers. A higher layer wins every conflict. A conflict means the lower layer is the bug.
It never means "the spec is stale".

| Layer | What | Where |
|---|---|---|
| 1 | **Principles** — unbreakable rules | `principles.md` |
| 2 | **Specs** — agreed designs; the only truth for intended behaviour | `specs/` |
| 3 | **Code + governed content** — code, READMEs, plans | repo, `scratch/plans/` |
| 4 | **Independent docs** — notes with no governing spec | `reference/`, `research/` |

Two gates. A principle changes only with explicit human approval. A spec's intent or
mandated mechanism changes the same way. Propose the change, wait, then write it. An agent may
revise everything else directly, and cascade the change downward. See the `doc-management`
skill for the full procedure.

## The tracked documents

| Path | Job | Not for |
|---|---|---|
| `principles.md` | the governing rules (B1-B3, T1-T10, P1) and why each exists | mechanism — that lives in specs |
| `specs/` | how each part is designed to behave. One subject per file | status, progress, or what is built |
| `architecture.md` | cross-cutting mechanism: package layout, transport, write semantics | per-feature design |
| `vocabulary.md` | the verb and noun tables every doc uses | content rules, which live in principles and specs |
| `deferred-capabilities.md` | **the TBD list** — see below, it is the most misused file here | bugs, roadmap, wishes |
| `reference/` | verified external facts: Figma API behaviour, coverage checklists | our design decisions |
| `decisions/`, `research/` | one-off investigations, dated, kept for provenance | anything still changing |
| `milestones/` | historical build records (M1-M4) | current work |
| `live-verification.md` | how to verify against a real Figma session | findings from doing so |
| `release-checklist.md` | the release procedure | release history |

## `deferred-capabilities.md` — the TBD list

Two tests. An item must pass BOTH:

1. **We will ship it.** The item is not a "might", and not an "if someone asks". It is a
   capability we intend to have.
2. **A specific reason blocks it now.** Name the blocker. "Nobody has built it yet" is not a
   blocker. It is a schedule.

The canonical shape reads like this: we should be able to source components from a team
library. Publishing a library needs a paid Figma plan, and we do not have one. So we cannot
check it. We defer it until we do.

Committed, blocked, and the blocker is named and checkable.

It does not hold:

- **Bugs.** Something behaves wrongly against its spec. Nothing blocks a bug. It is unfixed.
  → `scratch/qa/issues/`
- **Roadmap.** Work we intend, but nothing prevents it. → `scratch/qa/issues/2-improvement.md`
- **Wishes and ideas.** Unowned, undecided. → `scratch/`
- **Settled decisions.** "we route boolean ops to their own tool" is an answer, not a to-do.
  → the relevant spec
- **Internal quality work.** Refactors, test coverage. → `scratch/qa/issues/`

When an item's blocker clears, the item stops being deferred. Build it, or move it to the
backlog with the blocker struck. When it ships, move the row to `# Shipped — history` at the
bottom. Do not remove the row. The record of what was fulfilled and where is worth more than a
tidy list.

## The working area — `scratch/`

`docs/scratch/` is gitignored. Nothing there survives a fresh clone or a removed worktree.
Anything that must outlive the session belongs in a tracked doc above.

| Path | Job |
|---|---|
| `scratch/qa/issues/` | **the bug backlog** — the tracked home for anything with a `B`/`M`/`I`/`S` id. Its own README is the state doc |
| `scratch/plans/` | implementation plans, one per piece of work |
| `scratch/reviews/` | review and audit reports |

## Routing a new finding

Ask in this order. The first yes wins:

1. **Does something behave against its spec?** → a bug → `scratch/qa/issues/`
2. **Does a spec contradict a principle?** → fix the spec (gated if it touches intent)
3. **Will we ship this, and is something specific blocking it?** → `deferred-capabilities.md`
4. **Do we intend it, with nothing blocking?** → roadmap → `scratch/qa/issues/2-improvement.md`
5. **Is it a fact about Figma that we checked?** → `reference/`
6. **None of these?** → `scratch/`, and it may not be worth writing down

A finding that is hard to route is usually two findings.
