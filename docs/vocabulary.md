---
title: Vocabulary
created: 2026-09-04T20:35:00+08:00
tags:
  - reference
  - figma-bridge
  - vocabulary
  - ste100
type: reference
related:
  - "[[figma-bridge/docs/README]]"
---

# Vocabulary

Every doc in this repository uses the tables below. One verb names one action.
One action takes one verb. One thing takes one name.

One doc may say `check the build`. Another may say `verify the build`. The reader
must then decide whether those name one step or two. The tables remove that decision.
That is the whole purpose. It is also why the rule survives the boredom of writing the
same word nine times.

The tables govern prose only. They do not govern an identifier. A tool name, a field, a
file name and a label keep their own spelling inside backticks. A frozen heading, a
frozen block and a frozen table cell keep the word the source had.

## How to use the verb table

1. Read the whole doc first.
2. List the 3 to 8 actions the doc repeats.
3. Pick the verb for each action from the table below.
4. Keep the list open while you write.
5. Grep the draft for the banned alternates before you finish.

Two verbs for one action in one doc is a defect. One verb for two actions is also a
defect.

## Verb table

| Action | Verb | Banned alternates | Example |
|---|---|---|---|
| Compare a value or a state against a rule. | `check` | `verify`, `confirm`, `ensure`, `make sure` | The gate checks that `main`'s tip has not moved. |
| A schema tests an input and refuses it when it does not match. | `validate` | `sanity-check`, `assert`, `enforce` | The Zod schema validates every tool parameter. |
| Take a value from a node, a file, a store or a document. | `read` | `fetch`, `retrieve`, `get`, `pull`, `grab` | `get_node` reads the node spec. |
| Read the buffered change records. The read clears the buffer. | `drain` | `pull`, `flush`, `poll` | The agent drains the change feed before it writes. |
| Copy a package or a file from a remote server to disk. | `download` | `fetch`, `grab` | Claude Code downloads the package at install time. |
| A route obtains every artifact it needs, by download, by clone, or bundled inside another package. | `obtain` | `get` (for an artifact), `acquire`, `grab`, `pull` (for an artifact) | R2 obtains the source by clone. R3 obtains the package by download. |
| The agent, the user or CI runs a command, a script or a job to its end. | `run` | `execute`, `invoke`, `perform`, `kick off` | CI runs `bun test` on every push. |
| Put a long-lived process into a running state. Do not wait for its end. | `start` | `spawn`, `launch`, `boot`, `bring up` | The server starts the relay when the port is free. |
| A check, a hook, a gate or a warning acts because its condition matched. | `fire` | `trigger`, `go off`, `activate` | The wrap warning fires on the horizontal axis only. |
| The tool reply carries a value. | `return` | `emit`, `answer`, `hand back`, `yield` | `delete_node` returns the removed node's id and name. |
| An actor states a fact in words to a reader or to a caller. | `report` | `surface`, `display`, `show`, `print`, `expose` | The hook reports which files have a live Figma plugin. |
| The reply names a problem the tool did not refuse. | `warn` | `flag`, `caution`, `note` | The create warns when a FILL child collapses. |
| A message states which node, file, field or path it is about. | `name` | `call out`, `point at`, `single out` | The error names the parameter it refused. |
| Produce the canonical text form of a value (the expression grammar's spelling of it). | `render` | `emit` (for a text form), `serialize`, `print`, `spell` | The view renders `#3B82F6` for a solid fill. |
| The write side accepts a value in a given text form. | `express` | `produce`, `accept` (for a form), `encode` | The write side can express a gradient as `linear(…)`. |
| Add one new object: a node, a page, a style, a variable or a record. | `create` | `generate`, `produce`, `make` | `create_page` creates one page. |
| Assemble a whole out of parts: a bundle, an index or a design. | `build` | `generate`, `produce`, `make`, `compile` | The release builds `bin/server.js` from the packages. |
| Remove a thing from the document, the store or the file, on purpose. Nothing of it stays. | `remove` | `delete`, `purge`, `wipe`, `erase` | `delete_node` removes the node and its slot content. |
| Set a field, a buffer or an entry to no content. The thing itself stays. | `clear` | `empty`, `blank`, `reset`, `flush` | An empty `context` string clears the reserved key. |
| The relay, the buffer or a filter loses a frame, an entry or a field. | `drop` | `lose`, `swallow`, `miss` | The relay drops the frame and the server reports it. |
| The server or the Figma plugin will not run a command, and returns an error. | `refuse` | `reject`, `deny`, `decline`, `block` | The Figma plugin refuses a command for another file. |
| An operation starts and does not finish. | `fail` | `error out`, `blow up`, `break` | The release fails when two version fields disagree. |
| An actor puts a message on the wire toward a named peer. | `send` | `post`, `transmit`, `fire off` | The server sends the command over the relay. |
| A middle hop receives a message and sends it to the next hop. | `forward` | `relay`, `pass along`, `hand off` | The Figma plugin's UI iframe forwards the command to `code.ts`. |
| The relay sends one message to every client on a channel. | `broadcast` | `fan out`, `publish`, `multicast` | The relay broadcasts the frame to the channel. |
| The Figma plugin sends a frame the server did not ask for. | `push` | `emit`, `publish`, `notify` | The Figma plugin pushes a change record. `git push` is a Git name. |
| Turn a name, a key or an id into the thing it names. | `resolve` | `look up`, `locate`, `dereference`, `map to` | The server resolves `fileKey` to the file's channel. |
| List the nodes or the components that match a query. | `search` | `look for`, `hunt`, `query` | `search` searches one page at a time. |
| The agent or the reviewer finds a condition or a defect in a design (an intent, not a query). | `find` | `spot`, `discover`, `detect`, `catch` | The reviewer finds an orphan style. |
| Visit every node under a root. | `scan` | `sweep`, `crawl`, `traverse` | An unbounded scan stalls the session. |
| Follow a compound id down the tree, one level at a time. | `walk` | `traverse`, `descend`, `crawl` | The resolver walks the compound id down to the node (B81). |
| A node field follows a Figma variable. | `bind` | `link`, `wire up`, `tie` | `bind_variable` binds `space/8` to `gap`. |
| Put a named style on a node field. | `apply` | `link`, `put on`, `dress` | `apply_style` applies `Glass/Fill` to `fills`. |
| `code.ts` writes an already-parsed value onto a Figma property. | `assign` | `poke`, `patch`, `plug in` | The Figma plugin only assigns. The server parses. |
| Connect to a process that already runs. | `attach` | `latch on`, `adopt`, `re-use` | The server attaches to the relay that already listens. |
| A layer, a doc, a store or a node contains a thing. | `hold` | `live in`, `belong to`, `bake in`, `sit in`, `reside in` | The plugin layer holds every preference. |
| A message, a frame, a row or a reply transports a field or a value. | `carry` | `hold` (for a message), `contain`, `include` (for a field), `bear` | The register frame carries `version`. |

## Where more than one verb stays

Eighteen groups hold picks that a writer may confuse. Every verb in a group stays. Use
the test in its line to pick one. A pick appears in another verb's banned column only
where that cell scopes it, as `hold` (for a message) does.

- `check` and `validate`. A schema validates at an input door and refuses a bad value.
  Everything else checks.
- `read` and `drain` and `download`. A read leaves the source as it was. A drain also
  clears the buffer it read. A download copies from a remote server to disk.
- `obtain` and `download` and `read`. An obtain covers any route to an artifact. A
  download is one route: a copy from a remote server to disk. A read takes a value from
  a source it already has.
- `read` and `return`. A read takes a value from a source. A return carries a value in
  the reply.
- `drain` and `clear`. A drain reads first and clears second. A clear alone moves no
  value to the caller.
- `run` and `start`. A run ends and returns a result. A start leaves a process alive.
- `run` and `fire`. An actor runs a thing on purpose. A rule fires by itself when its
  condition matches.
- `return` and `report`. A reply returns a value. An actor reports a fact in words.
- `return` and `push`. A return follows a command. A push follows nothing the server
  sent.
- `render` and `return`. A read both renders and returns. A render is the text form of
  the value. A return is the reply that carries it.
- `create` and `build`. A create adds one object. A build assembles many parts into
  one whole.
- `create` and `author`. A create adds one new object. An author writes the content of a
  thing that already exists, such as a skill or a master's stated intent.
- `remove` and `clear` and `drop`. A remove leaves nothing behind. A clear leaves the
  thing with no content. A drop loses it without a decision. In change-feed.md and
  elsewhere, `lose` names an unintended loss and stays as the doc's own term for it.
  `drop` stays the verb for a deliberate ingest-time action everywhere.
- `resolve` and `search`. A resolve starts from one name and ends at one thing. A
  search starts from a query and ends at a list.
- `find` and `search`. A find starts from an intent and ends at a defect. A search
  starts from a query and ends at a list.
- `scan` and `walk`. A scan visits every node under a root. A walk follows one path
  down, one level at a time.
- `bind` and `apply` and `assign` and `attach`. After a bind the field follows the
  variable. An apply puts a style on a field. An assign writes one parsed value onto a
  Figma property. An attach connects to a process that already runs.
- `hold` and `carry`. A hold is static: the layer holds the rule. A carry is in transit:
  the frame carries the field.

`delete` may name the Figma API's own operation or a tool name (`delete_multiple_nodes`,
`no batch delete API`). Prose uses `remove`.

## Words that are nouns only

These words appear in the corpus as nouns. Never use one as a verb.

| Noun | What it names | The verb to use instead |
|---|---|---|
| `error` | the `{error, code}` envelope and the error code | `fail`, `refuse` |
| the tool surface | the agent-facing capability surface | `report` |
| the trigger | the event that starts a workflow or a skill | `fire`, `start` |
| the relay | the WebSocket pub/sub process | `forward`, `broadcast` |
| `live verification` | the practice `live-verification.md` defines | `check` |

## Words the tables do not reach

`set`, `write`, `parse`, `join`, `connect`, `install`, `commit`, `merge`, `discard` and
`record` keep their plain meaning. Each one already names one action in this corpus. Do
not swap any of them for a verb above. A word that appears in none of the three tables
also keeps its plain meaning.

An identifier is not prose, so no pick reaches it. `git push`, a push event in GitHub
Actions and `pull_changes` are names. The Promise API's `resolve` and `reject` are names
too. Each one keeps its own spelling.

A frozen region is not prose either. A heading, a fenced block and a table cell that
this pass freezes keep every word the source had. `## 4. Verify gates` stays as it is.

## Noun table

One name per thing across the whole corpus.

| Thing | Name | Never write | Note |
|---|---|---|---|
| The MCP server | **the server** | the MCP, the backend, the host | Registers the tool surface, parses expressions, owns the relay client. |
| The WebSocket pub/sub process | **the relay** | the broker, the hub, the socket server | Default port 18080. Holds no design semantics. |
| The Figma plugin | **the Figma plugin** | `plugin`, the add-on, the extension | Part of the bridge. A React UI iframe plus `code.ts`. |
| The Figma plugin's UI JS context (the iframe that holds the React UI and the WebSocket) | **the Figma plugin's UI iframe** | `the plugin UI`, the UI realm, the iframe, the UI side | It sends the register frame and stamps `epoch`. When a doc discusses the two contexts as a pair, `realm` may name the concept ("the two realms"), but the thing is the UI iframe. |
| The Figma plugin's main-thread JS context (`code.ts`, the Plugin API sandbox) | **the Figma plugin's sandbox** | the main thread, `the plugin sandbox`, the code side, the worker | It assigns parsed values and reads the document. It has no network. |
| The Claude Code plugin | **the Claude Code plugin** | `plugin`, `the CC plugin`, the extension | Skills, agents and commands. |
| The plugin layer (principle 14) | **the plugin layer** | `plugin`, the skill layer | It means the Claude Code plugin, never the Figma plugin. |
| The bridge layer (principle 1) | **the bridge** | the pipe, the transport layer | The server transport, the relay and the Figma plugin. |
| The tool layer (principle 4) | **the tool surface** | the API, the tool set, the interface | The agent-facing capability surface. It holds no opinions. |
| The caller of the tools | **the agent** | the AI, the model, the assistant, the LLM | The MCP client that calls a tool. |
| The person who uses the agent | **the user** | the customer, the client, the human, the end user | The person who installed the Claude Code plugin. |
| The per-file event buffer | **the change feed** | the feed, the event log, the stream | Retention is keyed on commands. |
| The relay routing unit | **the channel** | the room, the topic, the socket | One file, one channel (principle 3). |
| One Figma file | **the file** | the doc, the canvas | Identified by `fileKey` (principle 3). The node tree inside it is the document. In prose about the bridge, the tool surface or the change feed, `the file` means one Figma file. Name a file on disk by its path, or write `a file on disk`. |
| One markdown file in this repository | **the doc** | the document, the file, the page | `document` names the Figma node tree, never a markdown file. |
| One Claude Code session | **the session** | the conversation, the chat, the run | Identified by `sessionId`. |
| One git worktree | **the worktree** | the checkout, the workspace, the clone | A git worktree of this repository. |
| The `dev` to `main` pull request | **the release pull request** | the release PR, the release MR | It carries the `release:*` label. The verb `pull` never applies to it. |

Never write bare `plugin` in prose. Write `the Figma plugin` or `the Claude Code
plugin`. Write `the plugin layer` for principle 14. A bare use inside a frozen region stays as
the source had it.

## House rules

1. **Parentheticals.** A parenthetical that adds a fact becomes its own sentence. A
   parenthetical that names a rule id or a spec stays. `(principle 2)` and `(§6.5)` are
   examples of the second kind.
2. **Em dashes in prose.** Change each em dash to a sentence break, a colon or a
   comma. An em dash inside a heading, a table cell or a frozen region stays.
3. **Bold.** Remove bold from an ordinary word. Keep bold on a term at its definition.
   Keep bold on a rule id such as principle 1, principle 10 or principle 14. The leading label of a list item counts
   as a term at its definition. A numbered rule's label counts too. Keep both bold.
   Keep the italic `*Why:*` label.
4. **`Why` rationales stay.** Rewrite every `*Why:*` paragraph in `principles.md`.
   Rewrite every `Why` sentence elsewhere. Never remove one.
5. **Domain nouns.** One name per thing across the whole corpus. The noun table above
   holds the names.
6. **Identifiers are not prose.** A tool name such as `create_node` stays in
   backticks. A field such as `fileKey` stays in backticks. A label such as
   `release:minor` stays in backticks. Never change an identifier into a vocabulary
   verb.
