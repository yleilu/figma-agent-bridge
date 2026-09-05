---
title: figma-agent-bridge — Identifier Generation Spec
created: 2026-07-09T17:51:45+08:00
tags:
  - spec
  - figma-bridge
  - id-generation
type: spec
related:
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/specs/overview]]"
  - "[[figma-bridge/docs/specs/component-index]]"
---

# figma-agent-bridge — Identifier Generation

This spec is one standard for **random identifiers**. It covers message-correlation ids and
the per-session channel token. It applies to every runtime the codebase spans. The standard
is one shared helper, a named library algorithm, and short output. The helper depends on no
API that is absent in the Figma plugin's UI iframe.

## Two families — do not cross them

The codebase creates identifiers for two different purposes. The two purposes have opposite
requirements, so they use different tools.

| Family | Requirement | Tool | This spec |
|---|---|---|---|
| **Random identifier** — correlate a reply, name a session | every call **differs**; collision-resistant | `genId` / `genToken` (`nanoid/non-secure`) | ✅ governs |
| **Deterministic fingerprint** — detect change, version a set | same input **collides on purpose** | `sha1` (`node:crypto`) | ❌ out of scope |

The deterministic family is content-hashing: identical input must return identical output.
That family holds component-index `computeSignature` and `membershipFingerprint`. It also
holds the pagination cursor's `versionOf`. The family runs Node-side only. It is already a
named algorithm, and this spec does not reach it. Never use `genId` for a fingerprint. Never
use a hash for a fresh id.

## Constraints

- Runs everywhere. The same identifier code runs in three realms. The first realm is Node
  and Bun, which covers the server and the relay. The second is the Figma plugin's **sandbox**
  (`code.ts`). The third is the Figma plugin's **UI iframe**. On Figma desktop the iframe is a
  **non-secure context**. There the secure-context Web Crypto surface (`crypto.randomUUID`,
  `crypto.subtle`) is undefined and throws. The identifier path must therefore depend on no
  secure-context API.
- **Not a secret.** These ids are correlation keys within a localhost relay channel, not
  credentials. Uniqueness and collision-resistance are the only requirements. The ids need no
  cryptographic-strength randomness, and this spec claims none.
- **Short.** An id is compact enough to read in a log and in a wire frame. It is not a 36-char
  UUID.
- **Named algorithm, from a library.** The source is a maintained, documented generator. It is
  not a hand-rolled `Date.now()` and `Math.random()` concatenation.

## The standard

**Library:** [`nanoid`](https://github.com/ai/nanoid), via its **`nanoid/non-secure`** entry
point. The entry point uses the same nanoid algorithm. Its RNG is `Math.random()`, so it
carries no crypto dependency and runs identically in every realm. The code proven headlessly
in Node is byte-for-byte the code that runs in the iframe. The iframe path therefore cannot
silently diverge. The non-secure RNG is adequate precisely because these ids are not secrets.

**Home:** `packages/shared/src/id.ts`. The shared barrel (`packages/shared/src/index.ts`)
re-exports it. Every package imports it.

**Alphabet:** lowercase alphanumeric, `0123456789abcdefghijklmnopqrstuvwxyz` (36 symbols).
The alphabet is channel-safe and case-insensitive. It matches the channel-name grammar.

```ts
import { customAlphabet } from 'nanoid/non-secure'

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'
const id12 = customAlphabet(ALPHABET, 12)

/** A fresh random identifier. With a prefix: `<prefix>-<12 chars>`. */
export const genId = (prefix?: string): string =>
  prefix ? `${prefix}-${id12()}` : id12()

/** A fresh fixed-length token (default 8). */
export const genToken = (size = 8): string =>
  customAlphabet(ALPHABET, size)()
```

- **`genId(prefix?)`** → the id on any relay or message frame that expects a reply. It is also
  any per-connection tracking id. The body is 12 chars. The optional prefix is a
  human-readable tag, such as the command name. The prefix never carries meaning for
  correlation.
- **`genToken(size = 8)`** → a fixed-length opaque token. The default is 8 chars.

## Where it applies

- `genId` and `genToken` create every random identifier. No inline
  `crypto.randomUUID()` call remains in application code. No `Math.random()` id string
  remains. No ad-hoc char loop remains. This is the enforceable rule: a fresh identifier is a
  helper call.
- **Correlation ids (`genId`).** The relay creates its system-message reply ids and its
  per-connection client id. The server creates its command-send and notify ids. The request's
  `meta.requestId` is `genId('cmd')`, per
  [[figma-bridge/docs/specs/request-envelope|request-envelope.md]]. The Figma plugin UI
  creates its relay request id and its index-stale push id. *(`genId` does not create the
  request `sessionId`. It is the Claude Code `session_id`, hook-injected, per
  request-envelope.)*
- **Channel token (`genToken(8)`).** The token is the per-session channel name for a
  **never-saved** file. Such a file has no stable `figma.fileKey`. A **saved** file's channel
  is deterministic (`file-${fileKey}`, see [[figma-bridge/docs/specs/component-index]] file
  identity). That channel is not a random token. `genToken` does not apply there.

## Non-goals

- **Not a security token.** These ids carry no unguessability guarantee. Do not use one for
  auth or for signing. Do not use one for anything that a `Math.random()` stream would
  compromise.
- **Deterministic fingerprints and cursors** stay on `sha1`. See *Two families*.
- **Test fixtures.** Mock node ids in the test suite are throwaway sample data, not
  application identifiers. They are outside this standard.

## Collision characteristics

Over the 36-symbol alphabet, `genId`'s 12-char body spans 36¹² ≈ 4.7 × 10¹⁸ values.
`genToken(8)` spans 36⁸ ≈ 2.8 × 10¹² values. Both counts are far beyond the count of
concurrent correlation ids in flight on a channel. Both are also far beyond the count of live
per-session channels. Correlation ids are also short-lived. Each one is matched and discarded
on reply. The effective population is therefore tiny. Non-secure RNG does not change
this. Collision-resistance here is a function of output space and population, not of RNG
cryptographic strength.
