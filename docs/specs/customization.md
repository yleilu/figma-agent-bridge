---
title: User Customization Layer — figma-bridge-prefs & the figma-setup Helper — Design Spec
created: 2026-07-19T21:47:39+08:00
tags:
  - figma-bridge
  - spec
  - plugin
  - customization
  - preferences
type: spec
related:
  - '[[figma-bridge/docs/principles]]'
  - '[[figma-bridge/docs/specs/claude-plugin]]'
  - '[[figma-bridge/docs/specs/feedback-system]]'
  - '[[figma-bridge/docs/specs/overview]]'
---

# User Customization Layer

## Requirements

### Purpose
This spec defines the user-authored **preference layer**. That layer sits on top of the shipped
skills of the Claude Code plugin. It is the sanctioned home for taste, concrete values and
stricter-than-basic standards. It governs the user skill `figma-bridge-prefs`, the customization
half of the shipped helper `figma-setup`, and the shipped, inert template. It changes no tool in
[[figma-bridge/docs/specs/overview|overview.md]]. It partitions the plugin layer per
[[figma-bridge/docs/principles|principle 14]].

### Intent
1. Each kind of guidance must have one home. The shipped skills hold tool usage and the basic level
   of the three pillars. `figma-bridge-prefs` holds every concrete value and every
   stricter-than-basic standard. A design pattern ships in no skill.
2. Nothing must write a preference file into the skills directory of the user until the user
   explicitly asks for one. The layer adds no hook.
3. A user with no `figma-bridge-prefs` must receive the basic level of the three pillars from the
   shipped `figma-design` as the default.
4. Accessibility must be a preference. No shipped skill holds an accessibility threshold, the
   template ships WCAG AA as its default, and with no `figma-bridge-prefs` the reviewer states no
   threshold.
5. Only `figma-setup` may write `figma-bridge-prefs`, and its customization half must stay
   opt-in.
6. `figma-setup` must always write the skill named `figma-bridge-prefs`, and it must never take
   the target name from user input.
7. The template may only tighten the defaults. It must never hold a directive that relaxes
   verification or destructive-op safety.
8. An instantiated `figma-bridge-prefs` must carry `seeded_by: figma-agent-bridge` and its
   `template_version`, so that a later update or repair identifies it.
9. `figma-setup` must never clobber a user edit of `figma-bridge-prefs`. It may refresh only a
   pristine seed.
10. When `figma-bridge-prefs` exists, the `figma-designer` and `figma-reviewer` agents must load it
    and read its references. The load must not depend on description co-discovery.
11. An explicit value in the brief must outrank `figma-bridge-prefs`, and `figma-bridge-prefs` must
    outrank the shipped defaults.
12. No customization may suppress the hard floor: verification discipline and destructive-op
    safety. The reviewer must report a violation of the floor whatever `figma-bridge-prefs` says.
13. User scope must be the default scope of `figma-bridge-prefs`. Inside a git repo that already
    uses a design system, `figma-setup` must also offer project scope.
14. `figma-setup` must warn before a write when a user-scope `figma-bridge-prefs` would shadow a
    project-scope one, in both write directions.
15. A missing or malformed `figma-bridge-prefs` must degrade to the shipped defaults. The reviewer
    must never report an error for it.
16. `figma-bridge-prefs` content must never ride the feedback rail: no `record_feedback` and no
    `send_feedback` body holds it.
17. A taste, preference or default correction must route to `figma-bridge-prefs`, never into a
    shipped skill.
18. `figma-setup` must never copy, tailor or update over a symlinked instance, so that no write
    reaches the template through the link.
19. When no `figma-bridge-prefs` exists, the shipped build-loop skills must offer to run
    `figma-setup`, and they must write nothing.

## Design

### 1. Goal & non-goals

Serves intents 1 and 2.

**Goal.** Give the durable Figma preferences of every user, and of every team, a single, owned,
editable home. That home overrides the shipped skills where opinions legitimately differ. The
shipped skills stay universal. A user who customizes nothing still receives a professional baseline.
A user who spends one interview with `figma-setup` receives their house style. That style then
governs both building and review.

**The partition (from [[figma-bridge/docs/principles|principle 14]]).** A shipped skill holds only tool usage
and a basic level of the three universal professional practices, **the pillars**. The pillars are
design-system-first, component-first and everything-responsive. Everything else is a preference. The
user skill `figma-bridge-prefs` holds it: all concrete values, and any stricter-than-basic standard.

**Non-goals.**

- **No auto-seed of preferences.** Nothing writes a preference file into the user's skills directory
  until the user explicitly asks for one (see §6, §10). There is no `SessionStart` hook. This layer
  adds no hook at all. The helper that authors the overlay is `figma-setup`. Every user runs it. It
  does write outside the Claude Code plugin's directory, because it also materialises the
  Figma plugin payload. See [[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]] §5.1. That
  write carries no preferences. It is out of scope here. See §5.
- **No new tool.** This is a skills/template layer over the existing surface.
- **The dev/test instance** that exercises this layer is not shipped. On a dev checkout it is a
  symlink onto the template, never a copy. See §6 "Dev mode".

### 2. The layered model

Serves intents 1 and 4.

```mermaid
flowchart TB
    subgraph Tools["Tool layer (principle 9 - no opinions)"]
        T["MCP tools"]
    end
    subgraph Shipped["Plugin layer - shipped skills"]
        U["Tool usage (mechanics)"]
        B["Basic floor: the three pillars — design-system-first + component-first + everything-responsive"]
    end
    subgraph UserSkill["Plugin layer - user skill (NOT shipped)"]
        P["figma-bridge-prefs: strict levels + concrete values + all other taste"]
    end
    Tools --> Shipped
    Shipped --> UserSkill
    P -. raises the level, overrides upward .-> B
```

**Three buckets, one discriminator.** Guidance is one of:

| Bucket                          | Home                              | Examples                                                                                            |
| ------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Tool usage**                  | shipped `figma-design`            | mechanics, exact call patterns, limits to route around                                              |
| **Basic professional practice** | shipped `figma-design`            | the _basic level_ of the three pillars: design-system-first + component-first + everything-responsive |
| **Preference**                  | `figma-bridge-prefs` (user skill) | all concrete values (tokens, scale, type ramp, naming, breakpoints, icon grid), and the _strict level_ of the three pillars |

The discriminator answers one question. Why may the three pillars ship a default at all, and a brand
colour or spacing scale may not? A preference ships a default only if it has a
universally-defensible floor. The three pillars have one. It is a mild "prefer systematic design /
reuse / responsive" baseline that no professional objects to. Everything-responsive's floor is
directional too: masters hug, text wraps, squeeze-check before done. No number appears in any of it.
A brand colour or spacing scale has no universal default. Any default there imposes one team's taste
on all, so it ships nothing. This is the principle 14 rule, applied. The same test seems to admit
accessibility. "text should be legible" is likewise universally-defensible. Accessibility still
ships nothing, because the pillars are construction discipline. A directional "prefer systematic
design" is actionable with no number. An accessibility check, in contrast, is inert without a
concrete threshold. You cannot warn about contrast without a ratio. Accessibility therefore behaves
like every other concrete value, such as tokens, scale and ramp. It ships nothing, and it is not a
process floor.

#### 2.1 The layer law

Serves intent 1.

The bucket table above, stated as law, with the fourth bucket named:

- The Claude Code plugin's skill holds tool knowledge, the three pillars and the agent working
  contract. Those are the always-on obligations: verify, census, narrate.
- The prefs skill holds preferences, numbers and house taste.
- Patterns ship nowhere. A design pattern is a card-header arrangement, a list-item
  layout or a separator convention. Each one becomes a fixture line or a prefs entry, or it
  dissolves into an existing rule. It never enters a shipped skill.

Three structural rules follow. One concern takes one skill. One fact takes one home, and a
second statement becomes a pointer. A SKILL.md body holds only always-on content. Every
reference earns a named load trigger. The `plugin-reviewer` skill, on the user side, is the
audit that enforces all of this. It is run after any batch of skill edits.

### 3. The two levels

Serves intents 3, 4 and 12.

The same three pillars appear in both layers at different levels. The shipped skill holds the
**basic** level, the floor a user who customizes nothing receives. The `figma-bridge-prefs` template
ships the **strict** level. With no `figma-bridge-prefs`, the basic floor is the default. With it
present, it raises the level and supplies concrete values.

|                         | **Basic — shipped `figma-design`** (default when no prefs)                                                                                                   | **Strict — `figma-bridge-prefs` template** (opt-in)                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Design-system-first** | _Reactive:_ If a design system exists, adopt and extend it. Do not duplicate it. Use an existing token or style over a raw literal. On a blank file, offer a design system. Do not impose one. | _Proactive:_ Always establish tokens and styles first, even for a one-off. Never place a raw value that could be a token. Every value is bound. |
| **Component-first**     | The four-question litmus decides component-or-frame. The four questions are repeats, states, role-or-asset and screen-level block. Reuse before create. The census makes the litmus run. | _Everything placed on a page is an instance._ Prefer variants over duplicates. Never detach. Name by role. |
| **Everything responsive** | Nothing is FIXED without a reason. Masters hug and instances fill. Text wraps. Put floors on containers. Squeeze-check before done. | Every component survives any width. A text-bearing master requires a min/max contract. The house breakpoint widths and the measure cap apply. |

These are defaults, not hard floors. A user may tune them in any direction, for example by relaxing
design-system-first for a throwaway mockup. The hard, non-overridable floor is separate (§7). It
holds verification discipline and destructive-op safety. Accessibility is not in the floor. It is a
preference, shipped as the template's WCAG AA default. A user without `figma-bridge-prefs` therefore
has no accessibility check at all.

### 4. `figma-bridge-prefs` — the user skill (not shipped)

Serves intents 1 and 10.

`figma-bridge-prefs` is a single user-authored skill that overlays the shipped skills. It is not
shipped. The user's own skills directory holds it (§8). It is the SSOT for that user's or team's
preferences.

**Structure.** It mirrors the repository's own `SKILL.md` + `references/` convention, so each
shipped skill loads only the concern it consumes:

- `SKILL.md` is thin. It holds the precedence declaration (§7) and pointers to the references below.
- `references/house-style.md` holds the strict levels of the three pillars: design-system-first,
  component-first and everything-responsive. It also holds the concrete values. Those values are
  tokens, the spacing scale, the type ramp and the breakpoint widths. The rest are the icon grid,
  naming, file organization and data display. File organization means the page scheme and the
  masters. Data display means how a delta or a status renders. `figma-design` consumes this
  reference.
- `references/review-standards.md` holds the house scale, the token set and the type ramp that the
  reviewer checks against (§9). `figma-reviewer` consumes this reference.

`figma-connection` is pure mechanics and safety, and it takes no preference overlay.
`figma-feedback` takes none either. `figma-setup` is the helper, and it authors the overlay instead
of receiving it. `figma-bridge-prefs` therefore overlays the two build-loop skills, `figma-design`
and `figma-reviewer`.

### 5. `figma-setup` — the shipped helper

Serves intents 2, 5, 6 and 9.

`figma-setup` is a lightweight, Figma-specific skill-creator. The Claude Code plugin ships it at
`plugin/skills/figma-setup/`. The skill holds two responsibilities, and every user runs it. The
first responsibility materialises the Figma plugin payload and reports the manifest path to import.
That install step is mandatory, and [[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]] §5.1
specs it. The second responsibility is the one this spec owns, below. The two are independent. The
payload half carries no preferences. A run of the helper to install the Figma plugin seeds nothing.

**The customization half.** It authors and updates `figma-bridge-prefs`. No other path ever writes
the user skill. This half stays opt-in. A user may run the helper, install the Figma plugin, and
customize nothing.

- Instantiate on opt-in. On the user's explicit request, it reads the shipped template (§6). It
  writes `figma-bridge-prefs` to the chosen scope (§8). It then tailors the skill by interview.
- **Fixed target name.** It always writes the skill named `figma-bridge-prefs`. It never takes the
  name from user input, so there is no path-traversal surface. Any future name interpolation must
  validate `^[a-z][a-z0-9-]*$`. It must refuse `..`, separators and absolute paths. It must check
  that the resolved path stays under the intended skills directory.
- **Owns updates** (§9). It never clobbers a user edit.

### 6. The template — shipped, inert, git-tracked

Serves intents 4, 7, 8 and 18. The inert template serves docs/specs/claude-plugin.md intent 18. The dev-mode links serve docs/specs/dev-ops.md intent 6.

`plugin/skills/figma-setup/references/figma-bridge-prefs-template/` is a **shipped, git-tracked
template directory**. It mirrors the `figma-bridge-prefs` skill structure (§4): a thin skill file
plus `references/house-style.md` and `review-standards.md`. The skill file ships as `SKILL.md.tmpl`,
not as `SKILL.md`, and `figma-setup` renames it to `SKILL.md` on copy. Claude Code can therefore
never glob the template as a live shipped skill, whatever its skill discovery does. The template is
a supporting asset. Nothing ever auto-loads it as a skill. It stays inert until `figma-setup` copies
it wholesale into the user's skills directory. This is how good defaults ship without breaking principle 14.
Taste ships only as an opt-in template that the user consciously adopts and then owns. It never
ships as active shipped-skill guidance. The template `SKILL.md` frontmatter holds the
`template_version` (§9).

**Content.** The template holds the strict level of design-system-first and component-first (§3). It
also holds concrete starter values: a spacing scale, a token set and a type ramp. These are the
user's editable starting point.

**Dev mode: the instance is a symlink.** A real user receives a copy on the initial install and owns
it from that moment (§5, §9). A dev checkout inverts this. The local `figma-bridge-prefs` is a real
directory that holds entry-level symlinks onto this template, never a copy. Those links are
`SKILL.md → SKILL.md.tmpl` and `references → references/`. An edit to the template is itself the
test. The dev machine always runs the latest example, and the example is exactly what a user
installs. Two consequences follow:

- Every local prefs edit on a dev checkout is a **shipped-example edit**. The template holds no
  user-specific provenance, no temporary marker and no personal value. It holds only defensible
  defaults that an installing user would accept as-is.
- `figma-setup` must never copy, tailor or update over a symlinked instance. The symlink marks a dev
  checkout. A wholesale copy would write through the link into the template itself. Part 2 of
  `figma-setup` holds that guard.

A directory-level symlink is impossible by design. The template ships `SKILL.md.tmpl` precisely so
that nothing can ever glob it as a live skill. That is why dev mode links the two entries one by
one. `install:local --dev` is the sanctioned way to create or repair the links (dev-ops.md §3.6). It
also removes a user-scope duplicate that would shadow them. It never touches a divergent copy.

**Safety contract on the template.**

- **Additive / stricter-only.** The template may only tighten, for example by adding a scale or a
  stricter standard. It must never hold a directive that relaxes verification or destructive-op
  safety. A floor-preserving header states this. The template does set accessibility thresholds.
  Those thresholds are a preference, shipped as the WCAG AA default that the user then edits.
- **Lint-gated in CI.** The lint checks for valid frontmatter and a size under a cap. It also checks
  that the template introduces no `skip`, `relax` or `disable` of verify or safety. The lint
  does not scan the accessibility thresholds. They are a preference, not a floor.
  Two things guarantee the shipped accessibility default instead. The first is shipped-skill review
  rigor. The second is a positive lint assertion that the template still ships its WCAG AA default.
  The template is reviewed with the same rigor as a shipped skill.
- **Provenance stamped.** The instantiated file carries `seeded_by: figma-agent-bridge` and the
  `template_version` (§9). A later update or repair then identifies it, and the file is honest about
  its origin.

### 7. Trigger & precedence

Serves intents 10, 11 and 12.

**Trigger: how `figma-bridge-prefs` reaches the build loop.** The `figma-designer` and
`figma-reviewer` subagents consume the shipped skills. Description-based co-discovery is not
guaranteed there. The load path is therefore explicit, not incidental:

1. **Agent-def load (primary).** The `figma-designer` and `figma-reviewer` agent definitions load
   `figma-bridge-prefs` as a first step. They then read its `references/house-style.md` and
   `review-standards.md` for the concrete values. Their `tools:` whitelist holds both `Skill` and
   `Read`, so they can. `Skill` loads the skill. `Read` opens the references. These agents are
   otherwise MCP-only, so without `Read` the overlay's references are unreachable.
2. **Extension-point backstop.** Each shipped build-loop skill that consumes an overlay ends with
   one line. Those skills are `figma-design` and `figma-reviewer`. The line reads:
   _"If a skill named `figma-bridge-prefs` is in your available skills and not yet loaded, load it now; it raises the level of these defaults and supplies concrete values."_
   The check matches the exact name `figma-bridge-prefs`, never a substring, so it can never match
   the `figma-setup` helper. `figma-connection` and `figma-feedback` carry no such line.
3. **Description co-fire (best-effort only).** `figma-bridge-prefs` may carry a description that
   co-fires on design or review intents. Nothing depends on it.

**Precedence: override upward, within a hard floor.**

- A brief outranks the preferences. An explicit value in the brief being built from is the
  client speaking. Its own tokens, scale and scope are such values. `figma-bridge-prefs` governs
  what the brief leaves unsaid.
- `figma-bridge-prefs` wins on taste, policy and defaults. It raises the level of
  design-system-first and component-first. It supplies the concrete values. It sets the
  accessibility thresholds, and the template ships WCAG AA as the default. Without it, the shipped
  basic floor is the default, and accessibility is unchecked.
- It cannot cross the hard floor. Verification discipline and destructive-op safety are
  non-overridable. Verification discipline means export plus read-back. The agent must never
  fabricate a read-back. A customization may make any other check stricter. It must never suppress
  the floor. Accessibility is not in this floor. It is a preference the user sets, so with no prefs
  there is no accessibility check to suppress.
- The reviewer is the enforcer of the floor, not skill-prose ordering. `figma-reviewer` reports
  a verification violation or a destructive-op violation, whatever `figma-bridge-prefs` says. It
  checks accessibility against the loaded `figma-bridge-prefs` thresholds, which are WCAG AA by the
  template default. With no prefs it states no threshold, and the dimension is unchecked.

### 8. Scope & the shadowing guard

Serves intents 13 and 14.

`figma-bridge-prefs` may take **user scope** or **project scope**. User scope is
`~/.claude/skills/figma-bridge-prefs/`. It applies across all the user's Figma work, per machine.
Project scope is `<project>/.claude/skills/figma-bridge-prefs/`. Git commits it, and it is shareable
with a team.

- **Default: user scope.** The helper offers it first. The helper is context-aware. Inside a git
  repo that already uses a design system, it offers project scope as well. A house style is a team
  artifact that a committed skill shares best.
- **Shadowing guard (bidirectional).** Claude Code resolves same-named skills personal (user) >
  project, so a user-scope `figma-bridge-prefs` silently shadows a project-scope one. `figma-setup`
  guards both write directions instead of a silent wrong result. Before it writes a project-scope
  file, it detects an existing user-scope `figma-bridge-prefs`. It then warns ("a user-scope
  figma-bridge-prefs will shadow this project one"). The user-scope file is the default. Before
  `figma-setup` writes one, it detects an existing project-scope
  `<repo>/.claude/skills/figma-bridge-prefs/` in the current git repo. It then warns ("a user-scope
  figma-bridge-prefs will shadow this project's committed one"). This spec documents the guard here
  so that the interaction is never a surprise.

### 9. Updates & the contract version

Serves intents 8, 9 and 15.

The template evolves. An instantiated `figma-bridge-prefs` is the user's, and it diverges.
`figma-setup` owns the reconciliation:

- `template_version` is a contract version, not a cosmetic marker. It tracks the extension-point
  wording, the precedence semantics, and the sections and keys the reviewer reads.
- On a later `figma-setup` run, it compares the file's `template_version` to the shipped one. It
  then offers a diff or a selective merge. A **pristine** seed is byte-identical to its template and
  never edited. `figma-setup` may refresh such a seed safely. It never clobbers an edited file.
- **Graceful degradation.** The reviewer treats an absent or unparseable `review-standards` as
  _"no house standard"_. It then checks internal consistency instead: does the file use its own
  detected tokens, scale and ramp consistently? It also checks the hard floor of verification and
  destructive-op safety. It never checks against a shipped concrete scale. There is none.
  Accessibility is unchecked in that state. `review-standards` holds its thresholds. The reviewer
  never errors on a malformed or missing preference file.

### 10. Onboarding

Serves intents 2 and 19.

Every user already meets `figma-setup` while installing, because it materialises the Figma plugin
payload (§5). That encounter seeds no preferences. There is no auto-seed. Instead:

- The shipped build-loop skills' extension-point line adds:
  _"if no `figma-bridge-prefs` exists, offer to run `figma-setup`."_
  That is zero-config discovery, and nothing writes a preference.
- The README documents `figma-setup` as the way to set house style too. The user has already run
  that helper to install the Figma plugin.

### 11. Relationship to other specs

Serves intents 1, 4, 16 and 17.

- **[[figma-bridge/docs/principles|principles.md principle 14]]** holds the governing partition. Tool usage
  and the basic professional-practice floor ship. All else is a preference in the user skill. This
  spec is the mechanism, and principle 14 is the rule. Principles 9 and 12, the tool layer, are unaffected.
- **[[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]]** catalogs `figma-setup` and the
  user preference layer in §6. In §6.1 it states the basic floor. In §6.7 it points here as the
  SSOT. It also owns `figma-setup`'s other, mandatory half, which materialises the Figma plugin
  payload (§5.1).
- **[[figma-bridge/docs/specs/feedback-system|feedback-system.md]]** keeps opinion out of the
  neutral meta-tools, through its Layer split and principle 14. This spec adds the further guard (see
  Fold-back split, below). A taste or preference correction routes to `figma-bridge-prefs`, never to
  a shipped skill. `figma-bridge-prefs` content never rides the feedback rail off-box.
- `figma-reviewer`'s `references/checks.md` ships only the hard floor and the internal-consistency
  checks. The hard floor is verification discipline and destructive-op safety. The
  internal-consistency check asks whether the file uses its own detected system consistently. That
  reference also ships the accessibility how-to, the contrast-ratio formula. It ships no concrete
  house scale, token set, type ramp or naming rule. It ships no accessibility threshold either.
  Those are preferences. `figma-bridge-prefs` `review-standards` supplies them when installed, and
  that includes the WCAG AA accessibility default. Without it, the reviewer checks internal
  consistency plus the floor, and accessibility is unchecked.

**Fold-back split (privacy + the maintenance guard).** The `figma-feedback` skill-correction and
fold-back loop covers shipped skills only. A mechanics correction folds into the shipped skill. A
taste, preference or default correction routes to `figma-bridge-prefs` through `figma-setup`, and
it never enters a shipped skill. This guard keeps one user's opinions from accreting into the
shipped skills over time. Nothing ever quotes `figma-bridge-prefs` content into `record_feedback` or
`send_feedback`. The feedback rail must not carry a user's private house style, tokens or client
conventions off the machine.

## Acceptance criteria

- [ ] A user with no `figma-bridge-prefs` receives the basic design-system-first and
      component-first floor from `figma-design`. No preference file exists in their skills
      directory. This holds after a `figma-setup` run for the Figma plugin install, and after the
      user declines to customize.
- [ ] `figma-setup` instantiates `figma-bridge-prefs` from the template only on explicit request, at
      the chosen scope. It then tailors the skill by interview.
- [ ] With `figma-bridge-prefs` present, `figma-designer` and `figma-reviewer` load it. The
      agent-def step and the exact-name backstop both do this. Both agents then use its strict
      levels and concrete values.
- [ ] `figma-bridge-prefs` raises design-system-first and component-first. It supplies the values,
      including the accessibility thresholds. It cannot suppress verification or destructive-op
      safety. The reviewer still reports those findings.
- [ ] A user with no `figma-bridge-prefs` has accessibility unchecked. The reviewer states no
      contrast threshold, no touch-target threshold and no text-size threshold. The template still
      ships WCAG AA as the default the user adopts.
- [ ] The exact-name backstop matches `figma-bridge-prefs` and never `figma-setup`.
- [ ] `figma-setup` warns when a user-scope `figma-bridge-prefs` would shadow a project-scope one.
- [ ] The template passes the CI lint and carries provenance plus `template_version`. That lint
      checks valid frontmatter, the size cap, and no relax or skip of verify or safety.
- [ ] `figma-bridge-prefs` content never appears in a `record_feedback` or `send_feedback` body.
- [ ] A missing or malformed `figma-bridge-prefs` degrades to shipped defaults, never an error.

## Open questions

- **Concrete starter values.** The exact spacing scale, token set and type ramp that the template
  ships are a design task for the template itself. That task runs with shipped-skill review rigor.
