---
title: figma-agent-bridge Principles
created: 2026-06-22T16:30:00+08:00
tags:
  - principle
  - figma-bridge
type: principle
---

# figma-agent-bridge Principles

This doc is the **governing document**. Every other doc is subordinate to it. Those other
docs include `architecture.md`, the `specs/` docs and the plans. Every implementation
decision is subordinate to it too. When a design and these principles disagree, the
principles win. The other path is to change the principle first, on purpose, with human
approval.

Related docs: [[figma-bridge/docs/architecture]], [[figma-bridge/docs/specs/overview]],
[[figma-bridge/docs/milestones/README]], [[figma-bridge/docs/specs/expression-formats]] and
[[figma-bridge/docs/reference/figma-professional-practice]].

figma-agent-bridge lets an AI agent read and build Figma designs. It has three layers. The
whole discipline is that concerns never leak across them:

```mermaid
flowchart TB
    Plugin[plugin layer] -->|guides| Agent[agent]
    Agent -->|calls| Tool[tool layer]
    Tool --> Bridge[bridge layer]
    Bridge --> Figma[Figma]
```

- **The bridge**: the reliable, standardized transport between the agent and Figma. The
  bridge is the MCP server's transport, the WebSocket relay, and the Figma plugin that
  runs commands. It cares only about connection reliability and a consistent result/error
  contract. It never cares about design semantics. Principles 1-3 govern it.
- **The tool surface**: the agent-facing capability layer. It exposes everything the
  Figma API can do (*possible*). It makes that capability pleasant to use with compact
  formatting and batching (*useful*). It holds no opinions. Principles 4-13 govern it.
- **The plugin layer**: the Claude Code plugin, which holds skills, agents, and commands.
  The plugin layer holds all preferences, recommendations, and opinionated workflows. Do
  not confuse the plugin layer with the Figma plugin. The Figma plugin is part of the
  bridge. Principle 14 governs it.

> **The rule that joins the three layers:** each layer has exactly one purpose. A concern
> in the wrong layer is a bug. The tools hold no preferences. The bridge holds no design
> semantics. A skill holds no transport detail.

`architecture.md` and the `specs/` docs hold the mechanism, not this doc. The mechanism is
how these principles are met. It covers transport and reconnection, the typed
`{error, code}` envelope, and the async Figma calls. It also covers server-side parsing,
replace-not-merge write semantics, and the package layout. In server-side parsing the
Figma plugin only assigns. The principles stay a stable north star because the mechanism
stays out of them.

## 1. Bridge: a reliable, standardized pipe

The bridge moves commands to Figma. It returns results and errors faithfully and
consistently. Its promise is reliability and a **uniform contract**. Reliability means the
bridge connects, stays connected, and recovers. A uniform contract means every result and
every error has the same shape. The bridge never interprets what a node means.

**Why:** everything above depends on a bridge that is boring and trustworthy. When transport
shapes or error shapes are inconsistent, no tool and no skill can be consistent either.

## 2. Bridge: versioned and compatible

The whole app uses **semver** for its version. A breaking change bumps the minor version. A
patch bump marks a non-breaking change only. The bridge guards against a **version skew**
between the Figma plugin and the server. It compares the two sides on major and minor only,
and it ignores the patch. On a mismatch the bridge fails loudly with an actionable message.
The bridge never allows a silent breaking drift.

**Why:** an uncaught breaking change to the transport or the schema corrupts sessions
silently. The 2026-06-25 incident is that case. A comparison on semver major.minor trips
the check on every breaking change, and a harmless patch does not trip it. That rule is
neither too strict nor too loose. A rule that is too strict trips every release. A rule
that is too loose misses a break. The specs hold the mechanism. They name the version's
source and how the bridge compares the two sides.

## 3. Bridge: every command is addressed to exactly one file

The bridge never leaves the target file ambiguous. Every command carries its target file's
**stable identity**, the `fileKey`. The command runs against that file only. It never runs
against another file. It never runs against a guessed default. The command fails loudly
when the target file has no live, connected Figma plugin. It then asks the agent to choose.
The bridge does not retarget the command silently. It does not use "the only file that
happens to be open" as a default. A transport can reach more than one file at once. On such
a transport a write must never land in the wrong file.

**Why:** a silent mis-target corrupts the wrong design once more than one file is reachable.
That failure erodes trust fastest. "One file was open, so I edited it" is exactly the guess
this rule forbids. The file the agent meant may be the one that just closed. Two things
make multi-file safe. Every command names its file, and an unmatched target is a hard stop.
The specs hold the mechanism, not this doc. The mechanism includes the per-file channels,
the availability registry, and the plugin-side identity guard.

## 4. Tool: a clean, symmetric, organized facade over Figma

The tool surface is **symmetric** and very well-organized. Every read has a matching write.
Names, parameter shapes, and grouping stay consistent. The Figma Plugin API is sprawling
and inconsistent. The bridge absorbs that mess and never leaks it to the agent. One concept
has one canonical name, everywhere.

**Why:** an agent reasons far better over a small, predictable, symmetric surface than over
Figma's raw API. Consistency is what makes the tools learnable and composable.

## 5. Tool: round-trip fidelity

Round-trip fidelity is the sharpest case of symmetry. A node read in the **edit** format
writes back losslessly through `create_node` and `update_node`. Anything readable is
writable under the same name. Any field that cannot round-trip is a documented, deliberate
asymmetry. It is never a silent one.

**Why:** read-modify-write is the core agent loop. When the agent cannot write back what it
read, it cannot safely edit an existing design.

## 6. Tool: node view vs edit formats

A node read has two formats. The **view** format is compact and lossy. The `inspect*` tools
return it, and its purpose is to scan as many nodes as cheaply as possible. The **edit**
format is faithful. `get_node` returns it, and it round-trips (principle 5). A read defaults
to the view format. The agent uses the edit format only when it intends to write back. Other
data uses a single representation unless the trade-off between breadth and fidelity actually
demands two. That other data includes styles, variables and components.

**Why:** understanding a design needs breadth: many nodes, few tokens. Editing needs
fidelity: one node, complete. One format cannot be both.

## 7. Tool: token efficiency is first-class

Every tool aims to minimize the tokens an agent spends when it reads and writes. Output
defaults to the most compact form that still serves the task.

**Why:** the agent's context is the scarcest resource. A tool that floods the context is a
worse tool even when it is correct.

## 8. Tool: minimize round-trips; batching is offered, the agent decides

Every tool call is a latency round-trip to Figma. The tool surface therefore provides batch
affordances, so the agent can do more per call. The agent always chooses whether to batch.
The tool surface never forces a batch, and a batch is never the only path.

**Why:** round-trips dominate wall-clock time. A batch lets a capable agent cut latency. A
single-target call stays simple for everything else.

## 9. Tool: possible + useful, no opinions

The tool surface aims to expose every distinct capability the Figma API offers (*possible*).
It aims to hold one non-redundant tool per capability. It also aims to make those tools
**useful**, through formatting and batching. It holds no opinions about how a design should
be made.

**Why:** opinions age, and they vary by user. Capability and ergonomics do not. The tool
surface holds no opinions. That is what lets the plugin layer own them (principle 14).

## 10. Tool: honest capability

Every tool maps to a real Figma API. The tool **feature-detects** a capability that may be
unavailable. The tool then warns and degrades gracefully. It does not hallucinate the
capability, and it does not fail silently. The tool surface never promises what Figma
cannot do.

**Why:** a tool that claims a capability it lacks corrupts designs. It also erodes trust
faster than a missing tool ever would.

## 11. Tool: one expression grammar, one source of truth

All values use the **single expression grammar** in `specs/expression-formats.md`. Those
values include color, font, effect, layout, sizing, constraints, stroke and text. **One
shared parser** parses the grammar. No tool reinvents a format. The grammar is extended in
the doc and the parser together.

**Why:** one grammar lets the same string round-trip through a read and a write, and it keeps
every tool consistent. A per-tool format guarantees drift.

## 12. Tool: native to modern professional Figma practice

The tool surface makes the modern professional Figma workflow the path of least resistance.
Each part is at least as easy as the naive alternative, and the tool surface never blocks a
part. The workflow has three parts. The first part is **auto-layout over coordinates**. The
second part is **composition from components**. That composition uses variants, boolean
properties, text properties, instance-swap properties, and slots. The third part is
**binding to semantic tokens and styles over literals**. That binding covers layout numbers
too. An agent defaults to HTML-thinking: absolute frames, duplicated shapes, hard-coded
values. The tool therefore removes every reason not to build like a professional.

**Why:** in Figma, quality and maintainability come from this workflow, not from
pixel-pushing. Only the plugin layer should prefer it (principle 14). The tool surface makes
it effortless. Principle 12 refines principle 9. The full reference is
[[figma-bridge/docs/reference/figma-professional-practice]].

## 13. Tool: bounded by default; never let a call blow up the agent

Every tool is **bounded**. No single call returns unbounded output. No single call runs
unbounded work. A read and a scan carry a default budget or limit. They truncate the output
and return a continuation handle, a cursor or a receipt. That truncation stops a call from
flooding the agent's context. It also stops a call from exceeding the bridge's command
timeout. The tool surface serves a request for "everything" in safe, resumable pieces. It
protects the agent from one call that overflows its context, which is a token blow-up. It
also protects the agent from one call that hangs the bridge. An O(document) scan is one
such call, because it causes a timeout.

**Why:** the agent's context and the bridge's round-trip are both finite. An unbounded read
corrupts the session, and an unbounded scan stalls it. A tool that can sink the agent is
worse than one that returns a bounded page plus a way to continue. The read-model
implements principle 13, and D1 defines that model as a limit, truncation and a cursor.
Principle 13 refines principle 7. Compact is not the same as bounded, because a call can be
compact and still O(document).

## 14. Plugin layer: what ships vs what the user customizes

The tools never hold opinions (principle 9). Inside the plugin layer, a **shipped** skill may
hold two things only. The first thing is **tool usage**, which is how to operate the tool
surface. The second thing is a basic level of the universal professional practices. Those
practices are **design-system-first** and **component-first**. Both practices ship for two
reasons. The first reason is that they are **construction, not taste**. Construction is how
a design is built, not how it looks. The second reason is that each one has a
**universally-defensible default**. The Claude Code plugin therefore guarantees a
professional **baseline** for a user who customizes nothing.

Everything else is a **preference**. The **user preference skill** `figma-bridge-prefs`
holds every preference. A shipped skill never holds one. All **concrete values** are
preferences: tokens, the spacing scale, the type ramp and naming. Any
**stricter-than-basic standard** is a preference too. That standard includes how strictly
to apply design-system-first and component-first. A preference may ship a default only if
it has a universally-defensible floor. Design-system-first and component-first have such a
floor. A brand colour does not, and a spacing scale does not. Any default there imposes one
team's taste on all.

**Why:** the shipped layer serves every user, so it holds only the universal. The universal
is the mechanics and the basic floor of the construction workflow. The whole tool surface
is built around that workflow (principle 12). A user with no preferences still gets that
floor. `figma-bridge-prefs` raises the level and supplies the concrete values. Guidance that
encodes a particular value stops being universal. Guidance that encodes a
stricter-than-basic standard also stops being universal. Such guidance must be swappable,
so the user holds it.
