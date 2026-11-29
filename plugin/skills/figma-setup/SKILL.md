---
name: figma-setup
description: >-
  Use after installing or upgrading figma-agent-bridge to set up the Figma
  plugin: it copies the packaged Figma plugin files to a stable place the
  user owns and reports the one manifest path to import into Figma desktop.
  Also use when the user wants to set up, edit, or update their personal or
  team Figma house style and preferences — design-system-first /
  component-first strictness, spacing scale, tokens, type ramp, naming,
  file organization, data display, review standards — that figma-agent-bridge
  should follow; that job creates/updates the figma-bridge-prefs skill. Do NOT
  use for building or reviewing a design (that is figma-design / figma-reviewer).
version: 0.2.0
---

# figma-setup

Two independent jobs:

1. **Set up the Figma plugin** (Part 1). This part copies the Figma plugin
   files this package carries to a stable, user-owned path. It reports the one
   `manifest.json` path to import into Figma. Run it on a fresh install. Run
   it again after every upgrade.
2. **Author or update `figma-bridge-prefs`** (Part 2). This part is the user's
   own house-style overlay skill. Run it only on an explicit request. Never
   run it as a side effect of Part 1.

An unqualified _"set up figma-agent-bridge"_ means Part 1. Do not touch Part 2
until the user asks about house style, preferences, or standards.

This skill only sets up and authors. It never builds or reviews a design
itself. `figma-design` and `figma-reviewer` do that work.

---

## Part 1 — Set up the Figma plugin

The Claude Code plugin ships the built Figma plugin inside it. Figma cannot
load it from there, so this part copies it somewhere stable. Then it reports
to the user what to import. Full design: `docs/specs/claude-plugin.md` §5.1 in
the repo (not shipped).

### Where the files go

| Role                 | Path                                        | What it is                                                              |
| -------------------- | ------------------------------------------- | ----------------------------------------------------------------------- |
| **Source**           | `${CLAUDE_PLUGIN_ROOT}/figma-plugin/`       | `manifest.json` + `dist/{code.js,ui.html}`, inside the installed plugin |
| **Per-version copy** | `~/.figma-agent-bridge/versions/<version>/` | one directory per installed version — history and rollback              |
| **Active copy**      | `~/.figma-agent-bridge/figma-plugin/`       | a **real directory** holding the active version — what Figma imports    |

Why the detour, and the two rules that follow from it: Figma stores the
absolute paths it imported. Figma re-reads those files on every run.

- Copy, never symlink into the Claude Code plugin's directory. That directory
  is version-keyed. It is reclaimed on upgrade or uninstall, so a link into it
  dangles and the user's import silently breaks.
- `figma-plugin/` is a real directory, never a symlink. Whether Figma records
  a symlink's own path or its resolved target is unspecified. A resolved
  target would defeat the whole indirection.

### Steps

1. Resolve the installed Claude Code plugin's root. Use
   `$CLAUDE_PLUGIN_ROOT` when the environment carries it. Otherwise resolve
   the cached copy:

   ```bash
   root="$CLAUDE_PLUGIN_ROOT"
   [ -f "$root/figma-plugin/manifest.json" ] || root=$(
     find ~/.claude/plugins -type f \
       -path '*figma-agent-bridge*/figma-plugin/manifest.json' 2>/dev/null \
       | sed 's:/figma-plugin/manifest.json$::' | sort -V | tail -1
   )
   echo "$root"
   ```

   Older versions stay in the cache, so `find` may return several roots. The
   sort picks the highest version-keyed path. Check it by reading that
   root's `.claude-plugin/plugin.json` (step 2). If it is still ambiguous,
   ask rather than guess.

   The user is not on the Claude Code plugin's route when `find` returns
   nothing and `$CLAUDE_PLUGIN_ROOT` is unset. From a clone the user imports
   `packages/figma-plugin/manifest.json`. From the standalone route the user
   imports the `manifest.json` in the unzipped `figma-plugin.zip`. Say so. Do
   not invent a source.

2. Read the version from `<root>/.claude-plugin/plugin.json`. Its `version`
   field is always present. Use it as `<version>` below.

3. Write the per-version copy:

   ```bash
   mkdir -p ~/.figma-agent-bridge/versions/<version>
   cp -R "<root>/figma-plugin/." ~/.figma-agent-bridge/versions/<version>/
   ```

4. Activate it at the stable path. Copy over the existing contents. Do not
   remove the directory first. Figma remembers that path:

   ```bash
   # a stray symlink from an older setup would defeat the indirection
   [ -L ~/.figma-agent-bridge/figma-plugin ] && rm ~/.figma-agent-bridge/figma-plugin
   mkdir -p ~/.figma-agent-bridge/figma-plugin
   cp -R ~/.figma-agent-bridge/versions/<version>/. ~/.figma-agent-bridge/figma-plugin/
   ```

5. Check before you report anything. Check that all three files are present.
   Check that the active copy is a real directory:

   ```bash
   ls -l ~/.figma-agent-bridge/figma-plugin/manifest.json \
         ~/.figma-agent-bridge/figma-plugin/dist/code.js \
         ~/.figma-agent-bridge/figma-plugin/dist/ui.html
   [ -L ~/.figma-agent-bridge/figma-plugin ] && echo 'BAD: symlink' || echo 'ok: real directory'
   ```

   If anything is missing, report the failure and stop. Never give the user
   a path that is not importable.

### Report the path

Finish by reporting the one path to import, on its own line:

```
~/.figma-agent-bridge/figma-plugin/manifest.json
```

First run: the user imports it once.

1. The browser client cannot import a manifest. In the Figma desktop app, import the Figma plugin: Plugins → Development → Import plugin from manifest…
2. Select that `manifest.json`.
3. Open Agent Bridge from a Figma design file. It is absent in FigJam,
   Slides, and Dev Mode. That absence reads like a failed import, but it is
   not one. Opening it is the whole connection step: it auto-connects, with
   no Connect button and no channel id to copy.

On an upgrade, the path already held files. Step 4 replaced the contents at
that same path. So there is no re-import. Tell the user that explicitly, or
the user redoes the import for nothing. Figma re-reads the files the next time
it runs the Figma plugin. If the panel is open, close it and open it again to
load the new build.

Either way, the `manifest.json` and its sibling `dist/` must stay together.
The manifest names `dist/code.js` and `dist/ui.html` relative to itself.

### Upgrades and rollback

- Nothing refreshes the payload on its own. This skill is the only thing that
  does. The upgrade order is: refresh the marketplace → update the Claude Code
  plugin → reload or restart Claude Code → then run this skill. Run it before
  those, and it simply re-copies the old version.
- Keep `versions/`. It is the history. A rollback copies a different version's
  files over `figma-plugin/`, exactly as step 4 does.
- A stale payload is never silently wrong. The connect-time version handshake
  refuses a mismatched Figma plugin loudly. An `INCOMPATIBLE` report is
  `figma-connection`'s diagnosis. You usually fix it by running this part
  again.

---

## Part 2 — House style: the `figma-bridge-prefs` overlay

Part 2 is a lightweight, Figma-specific skill-creator for a user-authored
skill named exactly `figma-bridge-prefs`. On the user's explicit request it
instantiates that skill, or it updates that skill. `figma-bridge-prefs` is the
sanctioned home for one user's or team's house style. That house style holds
strict design-system-first / component-first levels, concrete tokens and
scales, naming, file organization, data display, and review standards. Full
design: `docs/specs/customization.md` §5 in the repo (not shipped).

### What this produces

Part 2 writes a single skill, always named `figma-bridge-prefs`. The name is
fixed. Part 2 never takes it from user input, so there is no
path-traversal surface. Part 2 copies the shipped template directory
`references/figma-bridge-prefs-template/` wholesale into the user's skills
tree. Then it tailors the copy by interview. The Claude Code plugin does not
ship `figma-bridge-prefs`, and `figma-setup` is the only path that writes it.
See `docs/specs/customization.md` §5 in the repo (not shipped). It holds the
full model of how the overlay reaches the build loop and overrides upward.

**Dev-checkout guard.** STOP if the destination already exists and is a
symlink into a figma-bridge repo checkout. STOP also if it contains such a
symlink. That is the dev machine, where the template is tested in place
through the link (`customization.md` §6 "Dev mode"). Never copy, tailor, or
update over it. A wholesale copy would write through the link into the shipped
template itself.

### Scope selection — user vs project

Two directories can hold `figma-bridge-prefs`:

| Scope                | Path                                        | When to offer it                                                                                                                                                                                                                                                  |
| -------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **User** (default)   | `~/.claude/skills/figma-bridge-prefs/`      | Always offered first — applies across all of this user's Figma work, per-machine.                                                                                                                                                                                 |
| **Project** (opt-in) | `<repo>/.claude/skills/figma-bridge-prefs/` | Only when the session is inside a git repo that already uses a design system (tokens, styles, or components already in play). A house style there is a team artifact worth committing and sharing. So offer this in addition to user scope, not instead of it. |

**Shadowing guard (bidirectional).** Claude Code resolves same-named skills
personal (user) > project. A user-scope `figma-bridge-prefs` silently shadows
a project-scope one. Guard both write directions:

- Before you write a project-scope copy, check whether
  `~/.claude/skills/figma-bridge-prefs/` already exists. Warn the user first
  if it does: _"a user-scope figma-bridge-prefs will shadow this project one"_.
- Before you write a user-scope copy (the default scope), check whether the
  current git repo already holds `<repo>/.claude/skills/figma-bridge-prefs/`.
  Warn first if it does: _"a user-scope figma-bridge-prefs will shadow this project's committed one"_.

Either way, let the user choose whether to proceed anyway, edit the
other-scope copy instead, or maintain both knowingly. Never write the skill
under any name other than `figma-bridge-prefs`, in either scope.

### Instantiate flow

The target directory name is always exactly `figma-bridge-prefs`, whichever
scope the user chose.

1. Resolve the template. It ships beside this skill at
   `references/figma-bridge-prefs-template/`. Resolve the absolute path at
   runtime if you do not already know it:
   ```
   find ~/.claude/plugins -type d -path '*figma-setup/references/figma-bridge-prefs-template' | head -1
   ```
2. Copy wholesale. Do not cherry-pick files. The template is a complete,
   self-consistent skill, and every reference in it matters:
   ```
   cp -R "<template>/." "<target>/"
   ```
3. Rename the skill file. The template ships its skill file as
   `SKILL.md.tmpl` on purpose, precisely so the template itself is never
   discoverable as a live skill:
   ```
   mv "<target>/SKILL.md.tmpl" "<target>/SKILL.md"
   ```

   Only the renamed copy becomes the real, loadable `figma-bridge-prefs`
   skill. The user's own skills directory holds that copy.
4. Tailor by interview. Ask the user for concrete values. Ask for the spacing
   scale, the token set, and the type ramp. Ask for naming conventions, file
   organization, and data display. File organization covers the page scheme
   and where masters sit. Data display covers how a delta or a status
   renders. Ask how strict design-system-first / component-first should be.
   Ask for review standards. Then edit the copied `references/*.md` files to
   match. Preserve the floor-preserving header in every file you touch. A
   tailoring edit may only tighten. For example, it adds a scale or a
   stricter rule. It must never relax verification discipline or
   destructive-op safety.
   Accessibility thresholds are a preference you set here. The template ships
   WCAG AA as the default. If a requested preference would cross that floor,
   say so plainly. Keep the floor intact. Do not encode the relaxation.

### Update flow

On a later `figma-setup` run against an already-instantiated
`figma-bridge-prefs`:

1. Read the installed `SKILL.md`'s `template_version`. Compare it to the
   shipped template's `template_version`.
2. If they differ, offer a diff or a selective merge. Walk the user through
   what changed, section by section. Do not overwrite silently.
3. A **pristine** installed copy is byte-identical to the template that
   seeded it, and it has no edits. You may refresh it to the latest template
   safely.
4. Never clobber an **edited** file. If the user has touched it, merge is the
   only path. A blind overwrite would destroy the user's house style.

### No hook, no auto-seed

This skill writes `figma-bridge-prefs` only when the user explicitly runs it.
There is no `SessionStart` hook, no install-time write, and no silent default
file. A user who never runs `figma-setup` gets the shipped basic floor from
`figma-design` and `figma-reviewer`. Nothing is ever written into that user's
config. Part 1 never runs Part 2 either. Part 1 copies the Figma plugin files
and leaves the user's skills tree untouched.
