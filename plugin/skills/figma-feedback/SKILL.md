---
name: figma-feedback
description: >-
  Use while driving the Figma MCP when you hit friction — a tool that silently no-ops,
  errors confusingly, contradicts the spec, is missing a capability, or MISLEADS ("I
  thought I could do X but I can't") — OR when the user asks to file feedback, OR when
  wrapping up Figma work whose task recorded friction (including a subagent's report that
  it recorded feedback). Teaches when and how to record a bug or proposal via record_feedback
  (standardized formats), and how the end-of-work review (a three-way Report / Defer / Discard
  gate) files or drops the backlog.
version: 0.2.0
---

# figma-feedback

This skill teaches when and how to record friction through `record_feedback`. It also
teaches how the top-level agent files an item at the end of a unit of work. The skill
holds two record flows, one per category. Each flow has a standardized body format.
`record_feedback` only records the item in the local backlog. The end-of-work review
files it (below).

---

## Flow 1 — BUG

Something is broken or wrong. Record it under `category: 'bugs'`.

Signals. Any one of these fires a bug report:

- **Silent no-op:** the tool returns success but nothing changed in Figma.
- **Confusing / unexpected error:** an error whose message does not tell you what to fix.
- **Contradicts the spec:** the tool description promises behaviour X. You got Y.
- **Skill-misleading:** _"I thought I could do X but I can't"_ and the skill set
  that expectation. Record it as a bug. The skill is wrong. If the miss is mechanics,
  correct the skill guidance as part of this session's work. The fix folds back like an
  accepted shortcut. If the miss is a taste / preference, write it into the user's
  `figma-bridge-prefs` through `figma-setup` instead. Such a miss is a house-style
  default, a threshold, or a naming choice. Never fold a preference into a shipped skill.
  Quote the misleading line. Never quote a line whose source is `figma-bridge-prefs`
  (house-style / review-standards). Describe the miss abstractly. Route it to
  `figma-setup`. More broadly, never include house tokens, scales, client names, or naming
  conventions in any `record_feedback` / `send_feedback` body.

**Body format:**

```
**What I did:** <tool call / action>
**Expected:** <correct behaviour>
**Actual:** <what happened>
**Repro:** <tool + params + result>
```

**Example.** `update_component` adds a TEXT property that never binds:

```
record_feedback({
  category: 'bugs',
  tool: 'update_component',
  title: 'update_component adds a TEXT property but never binds it → set_instance can\'t change instance text',
  description: `**What I did:** update_component(add TEXT "Label"), then set_instance({Label:"Revenue"}).
**Expected:** the instance's label text becomes "Revenue".
**Actual:** the property is set on the instance but no text node updates — it's bound to nothing.
**Repro:** update_component({componentId, add:[{name:"Label",type:"TEXT",defaultValue:"x"}]})
  → set_instance({instanceId, properties:{Label:"Revenue"}}) → get_node shows unchanged text.`
})
```

---

## Flow 2 — PROPOSAL

It works, but could be better, or something is missing. Record it under
`category: 'proposals'`.

Signals. Any one of these fires a proposal:

- **Better approach:** doing X this way would be cleaner or more reliable.
- **Shortcut:** a shorter path to the same outcome (see shape below).
- **Missing tool or arg:** you needed a capability the tool surface does not expose.
- **Lack of docs:** the tool's behaviour was unclear. Better documentation would help.
- **Feature request:** a genuinely new capability that would improve the workflow.

**Body format:**

```
**Context:** <what I was doing>
**Opportunity:** <better-approach | shortcut | missing tool/arg | missing docs | feature>
**Proposed change:** <concretely what would help>
**Why it helps:** <the benefit>
```

**Example.** `set_instance` should accept text overrides in one call:

```
record_feedback({
  category: 'proposals',
  tool: 'set_instance',
  title: 'set_instance should accept text overrides in one call',
  description: `**Context:** populating 4 stat-card instances took 12 update_node calls on compound child ids
  (I<inst>;<masterText>) with full text patches.
**Opportunity:** missing arg — no one-call way to set an instance's text content.
**Proposed change:** set_instance({instanceId, text:{"label":"Revenue","value":"$48.2k"}}).
**Why it helps:** N calls → 1; the compound-id + full-patch path is fiddly and error-prone.`
})
```

### Shortcut shape

A shortcut is a high-value proposal: a shorter path to the same outcome. Accepted
mechanics shortcuts fold back into the `figma-design` skill's recipes. A taste /
preference correction instead routes to the user's `figma-bridge-prefs` through
`figma-setup`. Such a correction is a house-style default, a threshold, or a naming
choice. It never folds into a shipped skill. `figma-bridge-prefs` content never rides the
feedback rail off-box. See `docs/specs/customization.md` §11 in the repo (not shipped).
Use this body format:

```
**Long path:** A → B → C → outcome
**Shortcut:** D → same outcome
**Why it helps:** <fewer steps / simpler / less error-prone>
```

**Example.** The instance text-child id is deterministic:

```
record_feedback({
  category: 'proposals',
  title: 'instance text-child id is deterministic — skip the per-instance get_node',
  description: `**Long path:** per instance: get_node(instance) → parse its text-child id → update_node(childId, patch)
**Shortcut:** the child id is deterministic — I<instanceId>;<masterTextNodeId> — build it from the
  master's text-node id captured once; skip the per-instance get_node entirely.
**Why it helps:** N get_node round-trips → 0; one master-time lookup serves every instance.`
})
```

---

## High-value litmus

A proposal earns its place when it does at least one of:

- Removes a silent failure or drift.
- Collapses a repeated A→B→C into one call.
- Unblocks a capability that needed a hack.
- Cuts read tokens on a common path.
- Improves read-back fidelity.
- Removes guesswork (least-surprise defaults, semantic ids over opaque ones).

Skip cosmetic, one-off, or cheaply-worked-around ideas. See
`references/high-value-proposals.md` for the eight categories and worked examples.

---

## `record_feedback` param mapping

| Param         | Type                      | Value                                                                                  |
| ------------- | ------------------------- | -------------------------------------------------------------------------------------- |
| `category`    | `'bugs'` \| `'proposals'` | The directory / issue stream the item routes to.                                       |
| `title`       | string                    | One-line heading — specific and scannable.                                             |
| `description` | string                    | The formatted prose body (the **What I did:** / **Context:** … block above).           |
| `tool`        | string (optional)         | The tool name when the feedback is tool-specific; omit for skill or workflow feedback. |

The `category` value is the directory name. There is no mapping and no pluralization.
Only `'bugs'` and `'proposals'` exist today. Adding a category is a project decision, not
an agent call.

---

## Etiquette

- Record, then review. `record_feedback` only records an item locally. It files
  nothing. Whoever hits the friction records it: a `figma-designer` subagent, or the
  main agent.
- **One item per distinct issue.** Do not bundle multiple issues into one record. Do not
  repeat the same issue twice.
- Never record expected errors. If the user passed invalid input and the tool
  returned an error, that is correct behaviour. Do not record it.
- **Zero-friction.** Record the item. Continue the task. Never derail for feedback
  bookkeeping.

## The end-of-work review (the human gate)

The top-level agent offers this review when it finishes a unit of work and reports the
result to the user. It offers the review only when this unit recorded new tool friction.
Its own `record_feedback` call records that friction, or a subagent reports the recording in
its report. The agent offers the review as its own wrap-up step, by its own judgment. No
hook forces it. It is an optional courtesy, not mandatory. Offer it once. Keep it
low-friction. Skip it if the moment is wrong. The review fires only on new friction this
unit. A purely-deferred older backlog does not re-raise on its own. Such a backlog holds no
new friction this time. It may linger, which is acceptable. When the review does fire it
acts on the whole pending backlog in one batch: new items plus anything deferred.
`AskUserQuestion` is a main-agent affordance, so subagents only call `record_feedback`. The
top-level agent runs this after they return. The agent never asks the user to triage issues
one by one. Every choice is on the whole batch.

1. Read the backlog. Call `list_feedback` to read every pending item and the remembered
   `identity`. Page the `cursor` to its end.
2. **Gate: one three-way choice, FIXED presentation.** Raise `AskUserQuestion` with exactly
   this shape. Do not reword, reorder, or re-default it. The user must see the same gate
   every time. The destructive option must never be first or default:
   - **header:** `Send feedback?`
   - **question:** `I captured N tool-friction note(s): "‹title 1›"[, "‹title 2›"][, …and K more]. Send them to the developer?` Fill `N` and up to 3 real titles from `list_feedback`. Append `…and K more` only when more than 3 remain.
   - options, in THIS order. Option 1 is the default:
     1. **`Yes, send`**: `File all N to the developer` plus the attribution. A remembered github identity appends `, as <name> <email>`. `name` defaults to `login`, and a private `email` defaults to the GitHub noreply address `{id}+{login}@users.noreply.github.com`. A remembered anonymous identity appends `, anonymously via the bot`. A first run (`identity` is null) appends `— I'll ask how to attribute first`.
     2. **`Not now`**: `Keep them in the backlog.`
     3. **`Delete`**: `Discard them unsent.`
   A dismissed question (Esc) counts as `Not now`. Never put `Delete` first. Never make it
   the default.
3. **On "Yes, send": attribution (first run only).** If `identity` is null, ask _under my GitHub
   account_ vs _anonymously_. To log in, call `github_auth_start`. Report the `user_code` and the
   `verification_uri` to the user. Then call `github_auth_poll`. Re-call it while the status is
   `pending`. Stop at `authorized`, `denied` or `expired`. If the user cancels, use anonymous
   instead. Nothing is filed yet. The server remembers the choice. Skip this step on later runs.
4. **Custom add through the built-in free-text.** The built-in free-text option is "Type
   something". If the user picks it and describes an issue in their own words, do not forward
   the raw text. Investigate it. Reproduce the issue. Identify the tool and the
   expected-vs-actual. Then write a proper bug or proposal in the standard format. Classify it
   `bugs` vs `proposals`. Pass it as `send_feedback`'s `add`.
5. **Send / keep / drop.**
   - **Yes, send →** `send_feedback({ send: <every pending path>, add?, identity? })`. Pass
     `identity` explicitly the first time, so the server remembers the choice. Then report the
     per-item results. On `auth-required`, offer to log in again. On `no-access`, offer the
     anonymous path.
   - **Delete →** `discard_feedback({ paths: <every pending path> })`. This call is a hard delete.
   - **Not now / dismiss →** do nothing. The store keeps the backlog.
