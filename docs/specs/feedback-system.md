---
title: figma-agent-bridge — Feedback System Spec
created: 2026-07-06T20:45:00+08:00
tags:
  - spec
  - figma-bridge
  - feedback
type: spec
related:
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/architecture]]"
  - "[[figma-bridge/docs/specs/tool-surface]]"
  - "[[figma-bridge/docs/specs/claude-plugin]]"
  - "[[figma-bridge/docs/specs/status-monitor]]"
---

# figma-agent-bridge — Feedback System

## Requirements

### Purpose
This spec obeys [[figma-bridge/docs/principles|the principles]], and the transport reuses
[[figma-bridge/docs/architecture|architecture.md]]. It defines a dogfooding loop. The agent records
the friction that it finds while it drives the server: a tool that silently no-ops, a missing
capability, or a confusing result. Without this loop, that signal is lost at the end of the
session. At the end of a unit of work, the agent runs a fast three-way gate with the user: Report,
Defer or Discard. On Report, the agent files each recorded item as a comment on one of two standing
category issues (bugs, proposals), anonymously through a CloudFlare Worker or under the GitHub
account of the user. The agent records, and the user decides whether to file an item and under
whose name.

### Intent
1. The agent must be able to record a friction item mid-task with one neutral tool call,
   `record_feedback`. The tool must hold no opinion about when the agent calls it.
2. The agent must file nothing until the user picks Report at the end-of-work gate.
3. The end-of-work gate must be one three-way choice on the whole batch. Report files each pending
   item, Defer sends and removes nothing, and Discard removes each pending item unsent. The agent
   must never ask the user to triage the items one by one.
4. The user must be able to file anonymously under a shared bot identity, or as themselves under
   their own GitHub account.
5. The server must remember the identity choice of the user, the anonymous choice included, so that
   the first-run attribution step does not come back.
6. Each item must be filed as a comment on one standing GitHub issue for its category. Both identity
   paths must comment on the same issues.
7. No shared secret must exist on the client side. The bot token must stay in the Worker, and the
   token of the user must stay on the machine of the user.
8. The user must never paste a token to the agent. The user must authorize the logged-in path in the
   browser.
9. The anonymous endpoint must refuse each malformed, over-limit or ungated request before any
   GitHub call, so that no anonymous caller can spend the bot token on it.
10. A send that fails must keep the item pending for a later review, and must report the reason and
    the recovery for each item.
11. The free text that the user adds on Report must reach GitHub only as a report that the agent
    composed after it investigated the problem. The raw text must never leave the machine.
12. Feedback must never pass through the relay or the Figma plugin.
13. The agent must offer the review only when the unit of work recorded new tool friction, and only
    one time for that unit.

## Design

### Design goals

Serves intents 1, 2, 3, 4, 5, 6 and 12.

The agent files nothing until the user picks Report at the end-of-work gate. That is the user
gate. When to record and how to run the review is plugin-layer guidance. The `figma-feedback`
skill holds that guidance (principle 14). It is never a tool opinion. The tools themselves are neutral
mechanisms. This feature captures the friction signal at the moment it happens. When the user
approves, the feature routes the signal into the project's own GitHub issues, so it can be triaged.

The design goals, in priority order:

1. **Zero-friction capture**. One neutral tool call (`record_feedback`) persists an item
   mid-task without derailing. The tool holds no opinion about when the agent calls it. A
   plugin-layer skill holds that guidance (principle 14).
2. **User gate**. The agent files nothing automatically. At the end of a unit of work the agent
   runs a fast three-way gate on the whole batch. The Report option reports the recorded issues
   to the developer. The Defer option holds them for a later review. The Discard option removes
   them. On Defer or dismiss the server sends nothing. The agent removes nothing, and the
   backlog stays. On Report the agent files the items as a batch. On Discard the agent removes
   the whole batch unsent. The agent never asks the user to triage issues one by one. On Report
   the agent then asks a first-run user how to attribute it. The user may add one issue in their
   own words.
3. **Attributable**. The user files anonymously, under a shared bot identity. The user files
   instead as themselves, under their own GitHub account, so they are the comment's author. The
   user makes the choice once. The server remembers it.
4. **Easy triage, tidy tracker**. There is one standing GitHub issue per category (`bugs`,
   `proposals`). Each item is a comment on its category's issue, so a weekly read is one thread
   per stream. The issue list stays uncluttered. Both identity paths comment on the same two
   issues. Only the comment's author differs.
5. **Rides existing rails**. Reuse the store and the tool/handler patterns. Add the minimum new
   surface. Keep the bridge contract uniform (principle 1).

#### Layer split (principle 14)

The feature is divided across layers, so no opinion leaks into the tools:

- **Tool layer**. The tool layer holds neutral capabilities. `record_feedback` is the capture
  capability. `list_feedback` / `send_feedback` / `discard_feedback` / `github_auth_start` /
  `github_auth_poll` are the review-and-file mechanism and the identity handshake. None of them
  decide when to fire or what to send. They are non-facade meta-tools, the documented principles 9 and 10
  carve-out (see [Principle alignment](#principle-alignment)). They are siblings of
  `record_feedback` and `report_status`.
- **Plugin layer**. The `figma-feedback` skill teaches the agent when to record. It teaches the
  agent when and how to run the end-of-work review: the three-way gate and the first-run form. It
  teaches the agent how to resolve identity.
  [[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]] §6.3 holds this opinionated workflow
  (principle 14). A tool description never holds it.

### Architecture

Serves intents 4, 6 and 12.

The **record path** persists a `pending` item to a local store (below). The **send path** is
agent-driven. At the end of a unit of work the agent reads the backlog (`list_feedback`). The
agent then runs the end-of-work review, which the skill owns. On Report the agent files the
recorded issues as a batch (`send_feedback`). On Discard the agent removes them unsent
(`discard_feedback`). Filing an item is a single GitHub call, a comment on the item's category
issue. There are two identity paths. They differ only in the comment's author:

- **Anonymous**. The path goes from the server to the CloudFlare Worker, which holds the shared
  bot PAT. The bot then files the comment.
- **Logged-in**. The path goes from the server to the GitHub API directly, with the user's own
  OAuth token. The user is the comment's author.

Feedback flows from the agent to the server, and from the server to the Worker or to GitHub. It
never traverses the relay or the Figma plugin's UI iframe. The relay carries no feedback
semantics. The Figma plugin's sandbox (`packages/figma-plugin/src/code.ts`) is never involved.
The Figma plugin's panel renders the agent status monitor
([[figma-bridge/docs/specs/status-monitor|status-monitor.md]]). The panel holds no feedback
surface.

```mermaid
sequenceDiagram
    participant Agent
    participant Server as MCP server
    participant Store as Local store
    participant Cred as Credential store
    participant Worker as CF Worker
    participant GH as GitHub

    Agent->>Server: record_feedback(category, title, description, tool?)
    Server->>Store: write feedbacks/<cat>/<file>.md (status pending)

    Note over Agent: end of a unit of work (skill-driven)
    Agent->>Server: list_feedback()
    Server->>Store: read pending (bounded, principle 13)
    Server->>Cred: read identity preference + cached identity
    Server-->>Agent: { pending[], identity }

    Note over Agent: gate — Report · Defer · Discard (+ optional "something else" on Report; dismiss = Defer)
    alt Report
        opt first run — no remembered identity (Form)
            Note over Agent: attribution — GitHub login vs anonymous
            opt human chooses "Log in with GitHub"
                Agent->>Server: github_auth_start()
                Server->>GH: POST /login/device/code (client_id, scope)
                GH-->>Server: { user_code, verification_uri, expires_in, interval }
                Server-->>Agent: { user_code, verification_uri, ... }
                Note over Agent: shows code + URL to the human
                Agent->>Server: github_auth_poll()
                Server->>GH: POST /login/oauth/access_token (client_id, device_code)
                GH-->>Server: { access_token }  (or authorization_pending / slow_down)
                Server->>GH: GET /user  (fetch identity for display)
                Server->>Cred: store token + identity, preference = github
                Server-->>Agent: { status: authorized, identity }
            end
        end
        Agent->>Server: send_feedback({ send[], add?, identity })
        Server->>Cred: remember preference = identity (when explicitly chosen)
        loop each sent
            alt anonymous
                Server->>Worker: POST { category, title, body, version }
                Worker->>GH: POST /repos/:o/:r/issues/:n/comments (bot)
            else logged-in
                Server->>Cred: read user token
                Server->>GH: POST /repos/:o/:r/issues/:n/comments (as the human)
            end
            GH-->>Server: { html_url }  (the new comment)
            Server->>Store: frontmatter → status sent, sent_at, comment_url
        end
        Server-->>Agent: { results[] }
    else Discard
        Agent->>Server: discard_feedback({ paths[] })
        loop each path
            Server->>Store: delete file
        end
        Server-->>Agent: { results[] }
    else Defer or dismiss
        Note over Agent: no-op — backlog kept
    end
```

### Identity & authentication

Serves intents 4, 7, 8 and 10.

The logged-in path files the comment as the user, so it needs a GitHub token that acts as the
user. The server reads that token through the **GitHub OAuth App device flow**. GitHub prescribes
this flow for headless clients and CLI clients. The user never pastes a token to the agent. The
user authorizes in the browser.

- **Public client, no secret shipped.** The device-flow token exchange requires only the OAuth
  App's `client_id` (public). GitHub's docs are explicit that _"the `client_secret` is not
  needed for the device flow."_ The build embeds the `client_id`. No secret is ever distributed.
  The app owner must enable the "Enable Device Flow" setting once.
- **Scope, and who can file.** The build sets one constant, `OAUTH_SCOPE`. Its value is
  `public_repo` while the repo is public, and `repo` when the repo is private. GitHub lets any authenticated user comment on a public repo's issue. The logged-in path
  is therefore open to everyone, not just collaborators. That is a key reason comments suit a
  public, community-facing tracker better than sub-issues do.
- **The handshake** (`github_auth_start` → `github_auth_poll`):
  1. `github_auth_start` requests a device + user code and returns
     `{ user_code, verification_uri, expires_in, interval }`.
  2. The agent reports the `user_code` and the `verification_uri`
     (`https://github.com/login/device`) to the user.
  3. `github_auth_poll` polls the token endpoint. It honors `interval`. It waits longer on
     `slow_down`. It returns `authorized` (the server holds the token), `pending`, `denied`
     (`access_denied`, the user cancelled), or `expired` (`expired_token`, restart).
  4. On `authorized` the server reads the identity (`GET /user`) and caches it.
- **Token lifetime.** An OAuth App user token does not expire by default, so the user authorizes
  once. GitHub revokes it only after a year unused. There is no refresh loop.
- **Identity for display.** `GET /user` returns `login`, `name`, and `email`. `email` is `null`
  when the user keeps it private. The display email is then the GitHub noreply
  address `{id}+{login}@users.noreply.github.com`, and the display name defaults to `login`.
  The gate reports `name <email>`.
- **No access.** A logged-in comment can still fail with `403`/`404` in edge cases: the user is
  blocked, the conversation is locked, or an interaction limit applies. The server then keeps the
  item. The agent offers the anonymous path instead.

**Prerequisites.** The app owner provides these out of band. The app owner registers one OAuth
App with Device Flow enabled (→ `client_id`). The app owner creates the two standing category
issues and sets their numbers (`BUGS_ISSUE`, `PROPOSALS_ISSUE`).

### Credential & preference store

Serves intents 5, 7 and 10.

A local store holds the identity **preference** (`anonymous` | `github`), the user's **OAuth
token**, and the **cached identity** (`login`, `name`, `email`). Its root is
`~/.figma-agent-bridge`, the same root as the feedback store. This store lets the gate report
`name <email>` across restarts. It also lets `send_feedback` reuse the remembered choice without
a new question. The server remembers the preference once. At login the server sets it to
`github`. When the user picks an identity, the server sets the preference to the `identity` the
user passes to `send_feedback`. The server therefore remembers an anonymous choice too. The
first-run attribution step never re-appears.

- **Secure by default, with a fallback.** The store writes the token through `Bun.secrets`.
  `Bun.secrets` is Bun's built-in credential API. It maps to the macOS Keychain, to the Windows
  Credential Manager (DPAPI-encrypted), and to Linux libsecret. It needs no native addon, so it
  works inside the deps-inlined server bundle. The store feature-detects `Bun.secrets`, which is
  recent and experimental. When `Bun.secrets` is unavailable, the store writes a `0600` file at
  `~/.figma-agent-bridge/credentials.json` instead. POSIX perms are a no-op on Windows. A
  DPAPI-encrypted file is the Windows hardening option.
- The client-side credential is the user's own. It is minimally scoped and device-flow
  authorized. The user never pastes it, and it is never a shared secret. It stays only on the
  user's machine. The shared bot PAT stays in the Worker. The Worker uses it only for the
  anonymous path.
- **Reset.** A send that returns `401` clears the stored token and marks the identity
  unauthenticated, so the next review re-offers login. A `401` means the token is revoked or
  invalid.

### Data model — one item, one Markdown file

Serves intents 3 and 6.

The store is a directory tree under a configurable root (default `~/.figma-agent-bridge/feedbacks`).
Each feedback item is one Markdown file. The subdirectory is the category, and each category
maps 1:1 to a standing GitHub issue. The file path is the item's identity, the handle the agent
passes to `send_feedback`. There is no separate id field.

```
~/.figma-agent-bridge/
  feedbacks/
    bugs/        → comment on BUGS_ISSUE
      2026-07-06T2014-resize-node-locked.md
    proposals/   → comment on PROPOSALS_ISSUE
      2026-07-06T2030-batch-postop.md
```

Frontmatter holds everything the gate preview needs to report an item. The body is natural
language for the user to read. The body becomes the GitHub comment body. The item's `title`
becomes the comment heading.

```markdown
---
title: resize_node silently no-ops on locked nodes
status: pending          # pending → sent | failed
version: 0.0.1           # figma-agent-bridge version at record time (from package.json)
created: 2026-07-06T20:14:00+08:00
tool: resize_node        # optional context chip; omitted if not tool-specific
sent_at:                 # ISO 8601, filled on successful send
comment_url:             # URL of the filed comment, filled on successful send
---

Called resize_node on a locked frame; got a success result but nothing changed.
Expected either a mutation or an explicit "node is locked" error.
```

| Field | Source | Purpose |
|---|---|---|
| `title` | agent (`record_feedback`) | Gate preview label; the comment's heading |
| `status` | server | `pending` → `sent` \| `failed` |
| `version` | server (`package.json`) | Ties the report to the build it came from |
| `created` | server | Sort order |
| `tool` | agent (optional) | Context chip; may be absent |
| `sent_at` | server | Audit; set on successful send |
| `comment_url` | server (from GitHub) | The filed comment's URL |

The category is the directory, not a frontmatter field. Routing is unambiguous end to end
(file → category → standing issue). The category value is the directory name, so `bugs` and
`proposals` are the two categories to start. To add a category, create a new subdirectory and an
issue mapping (see *Extending categories*).

Defer keeps, Discard removes, Report files. The gate acts on the whole batch. Defer (or
dismiss) leaves every item `pending` for a later review. Report files each item and moves it to
`sent`. Discard removes every pending item's file. Discard is not a status. The item is gone.
There is no per-item discard. The user chooses once for the whole batch.

#### Filename convention

The filename is `<ISO-8601-compact>-<slug>.md`, for example
`2026-07-06T2014-resize-node-locked.md`. The timestamp keeps files sorted and unique. The slug
comes from the title. The slug keeps the files easy for the user to read. The server creates
every filename.

### Components

Serves intents 1, 6, 7, 9, 10 and 12.

#### `packages/shared`
- A `FeedbackItem` type and a `FeedbackCategory` enum (`bugs` | `proposals`), colocated with the
  existing schema exports. The enum values equal the directory names. `ws-schemas` holds no
  feedback frame types. Feedback does not travel over the relay.

#### `packages/server`
- **`record_feedback` MCP tool**. It is a neutral capture capability. It runs entirely
  server-side. It writes the Markdown file with `status: pending`. Params: `{ category, title,
  description, tool? }`.
- **`feedback-store.ts`**. It is the only module that touches the feedback filesystem. It creates
  dirs, writes an item, parses and serializes frontmatter, lists `pending` (bounded), updates
  status (`markSent` / `markFailed`), and runs `discard`. `discard` removes a file outright. It
  is the removal behind `discard_feedback`. Frontmatter round-trips losslessly.
- **`credential-store.ts`**. It holds the identity preference, the OAuth token and the
  cached identity. `Bun.secrets` backs it, with a `0600`-file fallback (see [Credential &
  preference store](#credential--preference-store)).
- **`github-client.ts`**. It is the direct GitHub client for the logged-in path. It holds
  the device flow (`startDeviceAuth`, `pollDeviceAuth`), `fetchIdentity` (`GET /user`), and
  `postIssueComment`. `postIssueComment` files a comment on the category's issue
  (`POST /repos/:o/:r/issues/:n/comments`) and returns its `html_url`.
- **`worker-client.ts`**. It is the anonymous path. It sends an HTTPS POST to the CloudFlare
  Worker with `{ category, title, body, version }`. It returns `{ comment_url }`, the bot's
  comment URL. The request carries no credential. The Worker's gate is per-IP rate limiting, not
  a shared secret.
- **The review-and-file meta-tools** are global. They are machine-scoped and take no `fileKey`.
  They do not spread the `fileTargetParamsSchema` mixin, exactly like `record_feedback`.
  - `list_feedback({ cursor?, limit?=100 }) → { pending: FeedbackItem[], truncated, cursor?, identity: { preference, name?, login?, email? } | null }`
    returns a bounded page of the pending backlog (Rule A, principle 13). The skill drains the `cursor`
    until it is exhausted, to present the whole backlog. The reply also carries the remembered
    identity, so the agent can build the gate and decide whether to ask about identity.
  - `send_feedback({ send: path[], add?: { title, description, category }, identity?: 'anonymous' | 'github' }) → { results: { path, status: 'sent' | 'failed' | 'auth-required' | 'no-access', comment_url?, error? }[] }`
    files each `send` item as a comment on its category issue. The anonymous path goes to the
    Worker, and the bot files the comment. The github path goes direct as the user, through
    `postIssueComment`. When `add` is present, `send_feedback` records that item from the user
    and files it too. Each result carries the item's `path`, its `status`, and the `comment_url`
    on success. A result carries an `error` otherwise. A github `401` returns `auth-required`.
    The server then clears the token, and the next review re-offers login. A `403`/`404` returns
    `no-access`, and the agent offers the anonymous path. The skill can therefore report and
    recover per item. `identity` defaults to the remembered preference. When the user passes it
    explicitly on the first run, `send_feedback` persists it as the preference, so the server
    remembers an anonymous choice too.
    On Report the review passes every pending path as `send`.
  - `discard_feedback({ paths: path[] }) → { results: { path, ok, error? }[] }` removes
    each item's Markdown file from the store outright. There is no soft state and no network
    call. Each result carries the item's `path` and `ok`. A result carries an `error` if the
    removal failed, and the store then keeps the item. On Discard the review passes every pending
    path.
  - `github_auth_start() → { user_code, verification_uri, expires_in, interval }` starts the
    device flow.
  - `github_auth_poll() → { status: 'pending' | 'authorized' | 'expired' | 'denied', identity?, interval? }`
    polls for the token. On `authorized` the server stores the token and the identity, and
    returns them.
- **Config.** `FEEDBACK_DIR` sets the store root (default `~/.figma-agent-bridge/feedbacks`).
  `WORKER_URL` sets the anonymous path's endpoint, and it carries no credential. `REPO`,
  `BUGS_ISSUE` and `PROPOSALS_ISSUE` carry the numbers of the standing category issues. The
  direct logged-in path requires them client-side. `OAUTH_CLIENT_ID` and `OAUTH_SCOPE` configure
  the device flow.

#### `packages/figma-plugin`
- **No feedback UI and no feedback relay handling.** The panel is the status monitor. Feedback
  is agent-driven, and it never reaches the Figma plugin's UI iframe. `code.ts` is not involved.

#### `packages/worker` (CloudFlare Worker — anonymous path)
- The Worker maps `category → issue#` by convention (`<CATEGORY>_ISSUE`). It files a comment
  through the GitHub API (`POST /repos/:o/:r/issues/:n/comments`) with `GITHUB_TOKEN`.
  `GITHUB_TOKEN` is a fine-grained bot PAT with issues:write, held as a Worker secret. The Worker
  builds the comment body from `title`, `body` and `version`. It returns `{ comment_url }`. Its
  only secret is `GITHUB_TOKEN`. Vars: `REPO`, `BUGS_ISSUE`, `PROPOSALS_ISSUE`.
- **Openly reachable, self-protecting.** The endpoint accepts an uncredentialed request. The
  client is a published, publicly downloadable artifact, so any value shipped to it is readable
  by anyone. It gates nothing. The Worker protects itself instead. It rate-limits per client IP
  (below). It caps the payload size, and an oversized body is a `413`. It validates the input. A
  body that is not a JSON object is a `400`. An unknown `category` is a `400`. A missing or
  non-string `title`/`body` is a `400`. `version` is optional, and the Worker stamps it `unknown`
  when it is absent. Every one of these refusals happens before any GitHub call. Nothing an
  anonymous caller reaches can spend the bot PAT on a malformed or empty request.

##### Rate limiting (the anonymous path's gate)

- **Keyed on the client IP** (`CF-Connecting-IP`). The request carries no per-install identity, so
  the address is the only handle available.
- **Sized for a whole batch, not a single send.** The client sends one request per item. The
  end-of-work review files an entire pending backlog at once. The budget is therefore set well
  above any honest batch (60 per 60 s), not above one honest request. A real user never meets it.
  A runaway loop or a script does.
- Over the limit the Worker returns a `429`. It refuses the request before it makes any GitHub
  call, so a flooding client can never spend the bot PAT. The response carries a short reason,
  legible to the user. The server reports that reason as the item's `error`, so the user learns
  that the send was throttled rather than lost.
- One `429` stops the batch. Every item in a batch shares one address. Once the Worker refuses
  the server, the server stops calling the Worker. It marks the remaining items `failed` with the
  throttling reason, and it sends no further request. They stay pending, and a later review can
  re-send them.
- Fail closed if the gate itself is unavailable. If the limiter binding is missing, the Worker
  returns a `503` with a legible reason. It returns the same `503` if the limiter call throws. It
  does not file the comment ungated. The bot PAT is never spent on a request that was not gated.
  The client reports why, instead of an opaque `500`.
- **What it does and does not prevent.** It stops casual and accidental flooding: a runaway
  loop, a stuck retry, a script pointed at the endpoint. It does not stop a determined abuser
  who rotates addresses. Nothing keyed on IP can. This is not claimed as security. The
  backstops for that case are outside the request path. The bot PAT is fine-grained (issues:write
  on one repo) and rotatable. The two standing issues can be locked. Either backstop ends the
  abuse without shipping anything new to any client.

### The end-of-work review (plugin layer — `figma-feedback` skill, principle 14)

Serves intents 2, 3, 5, 11 and 13.

When to raise the review and how to frame it is opinion. The `figma-feedback` skill owns that
opinion ([[figma-bridge/docs/specs/claude-plugin|claude-plugin.md]] §6.3). This section
summarizes the review only to make the mechanism above legible. The skill is the source of truth.
The agent never asks the user to triage issues one by one. The choice is on the whole batch:

- **When.** The top-level agent offers the review when it finishes a unit of work and reports the
  result to the user. It offers the review only when this unit recorded new tool friction. The
  agent's own `record_feedback` call records that friction, or a subagent reports the recording
  in its report. It is the agent's own wrap-up step, by its own judgment. No hook forces it. It
  is an optional
  courtesy, not mandatory. The agent offers it once, at low friction, and skips it if the moment
  is wrong. Because the trigger is new friction this unit, an older backlog does not
  re-raise on its own. Such a backlog holds only deferred items and no new friction this time. It
  may linger until the next unit that records friction. That is an accepted trade-off for keeping
  the review unobtrusive. When the review does fire it acts on the whole pending backlog in one
  batch: new items plus anything deferred. `AskUserQuestion` never asks the user to triage issues
  one by one. `AskUserQuestion` is a main-agent affordance. A subagent only calls
  `record_feedback`, and then reports the recording in its own report. The `figma-design` skill
  carries this finish-step. There is no `Stop` hook.
- **Gate.** It is one three-way choice on the whole batch, and the agent always raises it. The
  gate asks `"I hit N tool limitation(s) — ‹a few titles› — what should I do?"`.
  - Report them, and file all N. For a returning user the Report option carries the remembered
    attribution: _Report as `name <email>`_ or _Report anonymously_. The user therefore sees which
    account, or the bot, will file the comments before they pick Report.
  - Defer to next time, and stop. The server sends nothing. The agent removes nothing. The
    store keeps the items for a later review. The agent treats a dismissed gate as Defer.
  - Discard, and remove all N unsent. The server clears the backlog, and the agent files
    nothing.
- "Something else" is an add on any Report. The gate always offers a free-text
  _"something else"_, so the user can add one issue in their own words on any Report. That offer
  is independent of the first-run attribution step below.
- **Attribution, for first-time users only.** On the first Report the agent asks the user
  _under my GitHub account_ vs _anonymously_. The first Report is the one where `identity` is
  `null`. When the user logs in, the server runs the device-flow handshake. The server remembers
  either choice, github or anonymous. A returning user therefore skips this step. That user
  Reports straight through under the remembered identity.
- "Something else" is composed, never raw. For the free-text the agent does not forward
  the user's words. It investigates first: it reproduces the problem, it names the tool and the
  expected-vs-actual, and it gathers context. It then writes a proper bug or proposal, classifies
  it, and files that as `send_feedback`'s `add`. The raw text never leaves the machine.
- **Filing.** Report files all pending items through `send_feedback`, where `send` is every
  pending path. The composed item, if any, rides `add`. `identity` is the resolved choice, which
  `send_feedback` remembers as the preference. Discard passes every pending path to
  `discard_feedback`, which removes the files outright. Either way the user chooses once for the
  whole batch. There is no per-item selection.

### Error handling

Serves intents 7 and 10.

| Failure | Behaviour |
|---|---|
| Record — dir/write fails | `record_feedback` returns an error result. There is no file. |
| Send (anonymous) — Worker unreachable / non-2xx | The item's frontmatter becomes `failed`. `send_feedback` reports it in `results`. The store keeps the item for a later review. |
| Send (anonymous) — Worker `429` (rate limited) | The item's frontmatter becomes `failed`, with the throttling reason as its `error`. The server abandons the rest of the batch without further requests. The address is the same, and the answer is the same. The server reports every remaining item `failed` with that reason. The store keeps them all, so a later review can re-send the batch. Nothing is filed. |
| Send (anonymous) — Worker `503` (gate unavailable) | The `503` behaves like any non-2xx. The item becomes `failed` with the Worker's reason. The store keeps it for a later review. Nothing is filed. |
| Send (logged-in) — GitHub `401` (revoked/invalid token) | The server clears the stored token and marks the identity unauthenticated. The store keeps the item. The next review re-offers login. |
| Send (logged-in) — GitHub `403`/`404` (blocked / locked / interaction limit) | The store keeps the item. The agent offers the anonymous path. |
| Device flow — `access_denied` / `expired_token` / `slow_down` | On `access_denied` the agent re-offers the attribution choice with the anonymous option. The items stay pending, and nothing is filed. On `expired_token` the agent restarts `github_auth_start`. On `slow_down` the server adopts the new `interval`. |
| Discard — delete fails | `discard_feedback` reports the failure in `results`. The store keeps that item in the backlog. |
| Server not running | The agent cannot call the tools. Nothing is filed. |

The bot PAT never leaves the Worker. The user's own token never leaves their machine, which holds
it in the server env and the OS keychain. No shared credential exists on the client side at all.
The build ships none. Config holds none. Nothing sends one to the agent. Nothing puts one on the
wire.

### Principle alignment

Serves intents 1, 7 and 12.

- **Principles 9 and 10, non-facade meta-tools (documented exception).** `record_feedback`,
  `list_feedback`, `send_feedback`, `discard_feedback`, `github_auth_start`, and
  `github_auth_poll` are meta-tools about the bridge experience, not Figma capabilities. They
  are admitted knowingly. The agent has no other channel to capture and file friction. They are
  quarantined in the `feedback` group.
  [[figma-bridge/docs/specs/tool-surface|tool-surface.md]]'s count formula records them as
  non-facade, siblings of `report_status`. Precedent: `get_document_info` / `close_plugin`.
- **Principle 14, no opinion in the tools.** The `figma-feedback` skill holds when to record. It also
  holds when and how to raise the review. Every feedback tool description states only what the
  tool does.
- Principle 1, uniform contract, and the relay stays dumb. Every feedback tool uses the standard MCP
  result/error contract. Feedback carries no relay frames at all. It never touches the bridge, so
  the bridge gains no feedback semantics.
- **Principle 13, bounded by default.** `list_feedback` returns a bounded page of pending items, never an
  unbounded flush of a large backlog.
- **No shared secret on the client.** This is a design property, and principles.md is silent on
  credentials. No shared secret exists anywhere on the client side. It is not in the build, not in
  config, and not in the request to the Worker. The bot PAT stays in the Worker. Per-IP rate
  limiting gates the anonymous endpoint, rather than a credential. A credential that must reach a
  publicly downloadable client is readable by anyone who wants it. It therefore buys no security,
  and it costs a secret to manage. The only client-side credential is the user's own token. It is
  device-flow-authorized, with no client secret shipped and nothing pasted. It is minimally
  scoped. It is OS-keychain-stored, on the user's own machine.

### Extending categories

Serves intent 6.

To add a category, for example `questions`, touch three things. First, the `FeedbackCategory`
enum in `packages/shared`. Second, a new subdirectory under `feedbacks/`, which the store creates
on first write. Third, a new standing issue and its `category → issue#` mapping. That mapping is
a `QUESTIONS_ISSUE` var in the Worker (anonymous path) and the client-side issue map (logged-in
path). There are no new tools and no relay changes.

### Testing

Serves intents 3, 9, 10 and 11.

- **server unit.** `feedback-store`: frontmatter round-trip, status update, and `discard` (the
  removal). `credential-store`: round-trip against a `Bun.secrets` mock and against the
  `0600`-file fallback (incl. feature-detect). `github-client`: the device flow (`start`/`poll`,
  including `slow_down` / `expired_token` / `access_denied`), `fetchIdentity`, and
  `postIssueComment` (success + `401`/`404`) against a mocked `fetch`. `send_feedback`: `send`
  (anonymous → mocked Worker, github → mocked GitHub comment with the user as its author) and
  `add` (created + filed). A mocked Worker `429` proves the batch stops after one refusal (one
  request, every item `failed`). `discard_feedback`: batch file removal.
- **worker unit.** These tests run against an injected `fetch` and a fake limiter, with no real
  network. An uncredentialed well-formed request files a comment on the category's issue. The
  limiter is keyed on `CF-Connecting-IP`. The Worker returns a `429` for a key the limiter
  refuses, and makes no GitHub call. It files the comment for a key the limiter allows in the
  same run. A throwing or unbound limiter fails closed with a `503`. An unknown category, a
  malformed body, and a missing/non-string `title`/`body` are each a `400`. An oversized payload
  is a `413`. None of the refusals calls GitHub.
- **e2e (mock Figma plugin).** This is N/A for these tools. The feedback meta-tools are
  machine-global. They never round-trip through the Figma plugin, so the mock Figma plugin's e2e
  harness does not apply. The handler tests above are the end-to-end coverage. Those tests use a
  real store, a real credential-store and a mocked `fetch`.
- **live-verify.** It covers the real three-way gate and the first-run form. It covers one real
  device-flow login. It covers one real comment filed as the user, and one filed as the bot.
  Report files every pending item. Defer leaves the backlog intact. Discard clears it unsent. The
  free-text "something else" ships a composed report, not the raw text.

### Out of scope (YAGNI)

Serves intents 2 and 4.

- **Switching a remembered identity mid-flow / an explicit logout tool.** Re-auth happens
  automatically on a `401`. A deliberate identity switch is deferred.
- **A GitHub App / fine-grained least-privilege token.** The OAuth App device flow is the chosen
  mechanism. The repo is public, so `public_repo` suffices.
- **Editing feedback bodies from the review.** Edit the Markdown file or the comment on GitHub.
- **Auto-send.** The gate is the point.
- **Reading GitHub comments back into the tool.** Triage is a separate read of the two issues.
- **Per-item arbitrary issue targeting.** The routing model is category → standing issue.

## Acceptance criteria

Run each command from the repository root. Each command passes when it exits 0.

- [ ] `(cd packages/server && bun test test/feedback-store.test.ts test/tools/feedback.test.ts)` (intents 1 and 3).
- [ ] `(cd packages/server && bun test test/tools/feedback-send.test.ts)` (intents 3, 5, 6, 10 and 11).
- [ ] `(cd packages/server && bun test test/credential-store.test.ts)` (intents 5 and 7).
- [ ] `(cd packages/server && bun test test/github-client.test.ts test/tools/github-auth.test.ts)` (intents 4, 8 and 10).
- [ ] `(cd packages/server && bun test test/worker-client.test.ts)` (intents 4 and 10).
- [ ] `(cd packages/worker && bun test)` (intents 7 and 9).
- [ ] `(cd packages/shared && bun test test/feedback.test.ts)` (intent 6).
