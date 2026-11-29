<!--
SYNC IMPACT REPORT
==================
Version change: 1.7.0 → 1.8.0
Amended (driver: `.project/audit-2026-11-28.md` §4 items 1–7, owner
direction 2026-11-28 to amend before the follow-up code changes; tracked as
feedback-code-audit-2026-11-28-0502 F034):
- Added Core Principle IX (Validate at the Trust Boundary): runtime
  validation of every inbound WS message/HTTP body at the boundary,
  allow-list validation and root confinement for user-derived paths,
  resource ids decide write location, required secrets fail at boot.
  Rationale: slug path traversal, uploads landing in the public catalogue,
  an empty-default cookie secret, unvalidated WS setters (audit §1 B1–B3,
  B6).
- Added Core Principle X (Whoever Subscribes Disposes): every
  subscription/timer/observer/listener has an owner that disposes it;
  rebuildable things get a rebuild test. Rationale: the engine leaked a
  store subscription and an interval per rebuild (audit §1 B4).
- Expanded Principle VI to shared logic and constants (title now "Named
  Types and Shared Logic Over Inline Duplication"); cross-package logic
  lives once in `packages/shared`. Rationale: a byte-identical lyric-walk
  function copied between pipeline and client (audit §3 H3). Material
  expansion, not a redefinition — the type rule is unchanged.
- Clarified Principle I: one source per value, narrow single-writer stores
  permitted, no mirrored copies, one persisted-preference factory.
  Rationale: lyrics visibility stored three ways; `HandlerContext.catalog`
  side-channel (audit §2 I).
- Expanded Principle VIII: CI compares `.env.example` against the keys the
  config module reads; only the config module reads `process.env`.
  Rationale: the parity check never ran in CI and would pass vacuously
  there (audit §2 VIII).
- Added a Quality Standard: CI runs every tier or the README names
  exclusions; `.svelte` files are typechecked. Rationale: shared tests,
  e2e and script tests never ran in CI; `.svelte` was never typechecked.
- Clarified Principle II: `.project/` ArDD records are history and exempt;
  anything describing current code is not.
- PATCH-level corrections folded in: Principle VII's rationale no longer
  states the long-closed test gap as current; the 1.3.0→1.4.0 report's
  "not yet implemented" note annotated as since implemented.
Two new principles plus expansions, none removed or redefined (MINOR).

Previous report (1.6.2 → 1.7.0):
Version change: 1.6.2 → 1.7.0
Amended: Quality Standards — added a Svelte idiom rule: new or
substantially rewritten client code uses Svelte 5 runes (`$props`,
`$state`, `$derived`, `$effect`, `.svelte.ts` modules for shared reactive
state); legacy-mode syntax (`export let`, `$:`, `on:` directives) is not
added in new code, and existing legacy code is migrated incrementally as
it is touched rather than in one big-bang change. Rationale: the client
runs Svelte ^5.59 but every component is in deprecated legacy mode, with
a few Svelte 5 forms (`onclick=`, snippets) and two stray `on:` directives
mixed in (SongPartModal.svelte) — no rule said which idiom new code should
use, so the mix was growing. `$:` also conflates derived values with side
effects, which is part of why App.svelte's ~26 reactive statements are
hard to follow. Driver: `.project/audit-2026-11-28.md` §4 item 8 (owner
decision, 2026-11-28: commit to runes, migrate incrementally). New
Quality Standard (material expansion), no principle removed or redefined
(MINOR).

Previous report (1.6.1 → 1.6.2):
Version change: 1.6.1 → 1.6.2
Amended: Quality Standards — added a requirement that any report
describing test results as "green"/"passing" must name which tiers
actually ran and flag any known-red tier, so the phrase can't silently
overstate coverage. Driver: feedback-e2e-suite-red-on-main-7b3f F002
(the e2e suite was red on `main` for an unknown period while prior
sessions still reported "tests pass"). Clarification/addition to Quality
Standards, not a Core Principle add/redefine (PATCH).

Previous report (1.6.0 → 1.6.1):
Version change: 1.6.0 → 1.6.1
Amended: Development Workflow — wording fixes only (PATCH): the stale
`/ardd-analyze` skill name updated to its current name `/ardd-status`
(renamed upstream; WORKFLOW.md already noted the rename), and the "ADD"
acronym updated to "ArDD" to match the toolkit's current name. No
principle added, removed, or redefined; no behavioral change.

Previous report (1.5.0 → 1.6.0):
Version change: 1.5.0 → 1.6.0
Amended: Project Scope & Intent — sanctions Phase 2 in-app authoring
(catalogue/song creation from the web UI), reversing two prior decisions:
pipeline.md's "operator-driven, offline… no upload mechanism or web form"
resolution, and the implicit CLI-only framing of catalog/catalogue creation
throughout pipeline.md. The web upload path is additive alongside the
existing CLI (which remains how a fresh/self-hosted deployment seeds its
initial catalog), gated by owner authentication, size limits, parse
sandboxing of attacker-supplied `.gp`/zip/XML content, and staging before a
file enters the live catalog. The public Railway deployment must not accept
uploads until real consent/ToS text replaces the `dev-placeholder`
(datamodel.md Production Annotations) — a runtime gate, not an absent
feature; self-hosted/local deployments are not blocked on that text. No
Core Principle removed or redefined (MINOR). Driver:
`.project/design-user-accounts-2026-07-12.reviewed.md` (§7 Phase 2, §8
ripple inventory, §9/§12 owner decisions) plus
`.project/plans/research-phase-2-in-app-authoring-scoping-2026-07-14-6879.md`
(storage tier and consent-sequencing owner decisions, 2026-07-14).

Version change: 1.4.0 → 1.5.0
Amended: Project Scope & Intent — deployment scale/audience posture.
Reversed the "no auth / no durable datastore" scope decision now that the app
is publicly deployed: sanctioned optional OAuth user accounts (Google/GitHub)
and the project's first durable datastore (Postgres, for identity, catalogue
membership, and revocable server-side sessions) as first-class directions.
Strictly additive — the anonymous path stays fully functional, login is never
forced, and the server runs with no DB configured (auth/persistence
self-disable). Session state stays memory-only; infrastructure.md's "no
durable backing store" is narrowed to session state, not deleted. Rate
limiting still not required. No Core Principle removed or redefined (MINOR).
Driver: .project/design-user-accounts-2026-07-12.reviewed.md (§12 owner
decisions, §13 adversarial resolutions). Follow-ups (done): /ardd-refine
datamodel (User, CatalogueMembership, AuthSession) and infrastructure (OAuth
flow, cookie/WS identity + Origin check, out-of-band Postgres + sealed
secrets, DB-optional boot, re-lock-on-host-change).

Version change: (none) → 1.0.0
Added sections: all (initial)

Version change: 1.0.0 → 1.0.1
Resolved: deployment scale/audience open question (self-hosted/
small-group, no auth/rate-limiting requirement). Clarification only,
no principle redefined.

Version change: 1.0.1 → 1.1.0
Added: Core Principle V (Check Library Idioms Before Building Custom
Mechanism). Rationale: the live-rendering pivot (datamodel.md, pipeline.md,
infrastructure.md, ui.md) removed a whole reconciliation layer
(`LayoutMap`, per-density SVG pre-rendering) that existed only because the
prior design didn't use alphaTab's own built-in cursor and rendering
model. The custom mechanism was built to solve a problem the library
already solved natively.

Version change: 1.1.0 → 1.2.0
Added: Core Principle VI (Named Types Over Inline Duplication).
Rationale: `Participant.selectedPart` and the `part-select` wire
message's `part` field were both hand-typed as `number | 'lyrics' | null`
independently, with nothing tying them together — caught during an
`/ardd-critique` pass on the song-catalog-selection feature.

Version change: 1.2.0 → 1.3.0
Added: Core Principle VII (Test-First Development). Rationale: a task in
the lobby-cursor-modes implementation required a scripted test with no
test runner or test file anywhere in the repo to write it against —
every handler "tested" up to that point had only been verified manually.
This principle backs an assumption `/ardd-implement`'s own rules already
made but the constitution never actually required, and names the
resulting gap (client, shared, and nearly all of server currently
untested) as a present violation, not a grandfathered one. Follow-up:
run `/ardd-verify` to log the gap in `DEFECTS.md`, then backlog closing
it via `/ardd-feature` or a `/ardd-plan` pass.

Version change: 1.3.0 → 1.4.0
Added: Core Principle VIII (Config via .env, Synced by Example). Rationale:
config values (PORT, CATALOG_ROOT, VITE_BACKEND_PORT, HOST_REASSIGN_GRACE_MS,
REQUIRE_SONG_CONSENT) are currently set ad hoc via shell env-var prefixes
scattered across playwright.config.ts's webServer commands and package.json
scripts, with no single file a developer can inspect for the full set —
and this already caused a real bug this session: `VITE_BACKEND_PORT=6081`
prefixed only the first half of a `build && preview` command, so `preview`
silently re-read vite.config.ts with the var unset and proxied to the wrong
backend, with no error anywhere. A single `.env` (git-ignored, since it may
hold real secrets once a public-deployment posture is pursued) plus a
lint-enforced `.env.example` closes exactly that class of drift going
forward. Not yet implemented — no `.env`/`.env.example`/lint script exists
yet; this records the intended design ahead of building it. (Annotated in
1.8.0: since implemented — `server/.env.example`, `client/.env.example`,
`scripts/check-env-parity.mjs`, and the pre-commit hook.)
-->

---
name: constitution
status: stable
last_updated: 2026-11-28
next_step_prompt: auto
delegation: eager
merge_policy: auto
---

# sync-tab-scroll Constitution

## Project Scope & Intent

A synchronized tab-scrolling app for musicians playing together remotely:
participants join a shared session, each follows their own instrument part,
and tab scrolling/lyrics/metronome stay in lockstep, driven by a session
host. This is a rebuild of an earlier project (`sync-scroll`) that worked
functionally but accumulated architectural drift across 16 incrementally
bolted-on features. The rebuild's purpose is to fix that drift at the root —
not to change what the app does, but how its code is organized and kept
honest over time.

Deployment scale/audience: originally a self-hosted/small-group tool with
the same trust model as sync-scroll. That premise no longer fully holds — the
app is now publicly deployed (Railway, `*.up.railway.app`) and reachable by
untrusted traffic. Accordingly this constitution now sanctions **optional
user accounts** (OAuth — Google/GitHub) and the project's **first durable
datastore** (Postgres, for identity, catalogue membership, and revocable
server-side sessions) as first-class directions, reversing the earlier
"no auth / no durable store" posture (design of record:
`.project/design-user-accounts-2026-07-12.reviewed.md`).

This reversal is strictly **additive and never coercive**: the anonymous /
logged-out experience stays fully functional and login is never forced
anywhere in the core loop; the server must run with **no database
configured** — auth and persistence self-disable when unconfigured, so local
dev, CI, tests, and self-hosted deployment keep working unchanged. Session
state stays **memory-only** (the datastore holds durable identity/membership/
session records, not live sessions); infrastructure.md's "no durable backing
store" statement is therefore **narrowed to session state**, not deleted.
Rate limiting is still not required by this constitution — a separate,
still-open hardening concern. Code should not make adding these later a
rewrite, per the standing intent.

**Phase 2 — in-app authoring** (design of record: the same
`design-user-accounts-2026-07-12.reviewed.md`, §7/§8/§9/§12) additionally
sanctions a signed-in catalogue owner creating/editing catalogues and
adding songs from the web UI — reversing pipeline.md's prior "no upload
mechanism or web form" resolution for this one path. The existing
operator-run CLI (`create-catalogue`, the pipeline's extraction stages,
`record-consent`) is **not replaced** — it remains how a fresh or
self-hosted deployment seeds its initial catalog; the web path is an
additional entry point for an already-running server's authenticated
owners. Storage is a Railway volume, in the same on-disk format the
pipeline already writes (owner decision, 2026-07-14) — there is no second
storage format to keep in sync. Uploads are gated by owner authentication,
size limits, and parse sandboxing/timeouts, since the server now parses
attacker-supplied `.gp` (a zip container) at request time. The public
Railway deployment must not actually accept uploads until real consent/ToS
text replaces the `dev-placeholder` `tosVersion` (datamodel.md's Production
Annotations already names this gap) — building the mechanism is not gated
on that text, only the public deployment's live acceptance of it is
(owner decision, 2026-07-14).

## Core Principles

### I. Single Source of State

Application state lives in one reactive store per runtime (client store,
server session store). No shared mutable context objects (plain objects
threaded by reference between modules so "mutations are visible to both
sides") are permitted as a substitute for the store. If two modules need to
see the same state, they read from and write through the store — not a
side-channel object.

"One store per runtime" means one source per value, not literally one
object. A narrow, purpose-specific store is permitted when it holds state
that doesn't belong in the main store — high-frequency ephemeral state
(beat/progress ticks, which would otherwise wake every main-store
subscriber), or a persisted user preference — provided each value lives in
exactly one store and has exactly one writer. A value must never be
mirrored across two stores, a store and a module variable, or a store and
`localStorage`, with code keeping the copies in step by hand. Persisted
preferences all go through a single persisted-preference factory, and
consumers (renderers, engines, components) subscribe to it; none reads
`localStorage` directly.

*Rationale*: sync-scroll's client had a real reactive store (Alpine) sitting
unused next to hand-rolled mutable context objects (`LayoutCtx`,
`HandlerCtx`) threaded through `index.ts` and `ws-handler.ts`. This produced
non-obvious data flow and a comment explicitly justifying the workaround
instead of fixing it. The 1.8.0 clarification came from the 2026-11-28 code
audit (`.project/audit-2026-11-28.md` §2 I): lyrics visibility was held in
`localStorage`, an engine-module variable and `clientStore` at once, kept
in step by hand-paired `persistX()`/`setEngineX()` calls across ten
copy-pasted preference modules, while the server threaded a mutable
`catalog` field through a shared `HandlerContext` so HTTP-side rescans
were "visible" to WS handlers — the exact side-channel this principle
forbids.

### II. No Dead Architecture

When an approach is replaced, the old approach is deleted in the same
change — not archived in place, not left "for reference" in a directory
that no longer exists in practice. Documentation describes only what is
actually true of the current codebase; a README that references a removed
directory or an unused dependency is a bug.

ArDD's own records under `.project/` (plans, tasks, feedback, research,
design drafts and their reviews) are history, not documentation of the
current code, and are exempt: they describe what was decided when, and
are never edited to match later code. Anything that claims to describe the
code *as it is now* — README, artifacts, code comments, and this
constitution's principles and rationales — is not exempt.

*Rationale*: the tab pipeline pivoted from MIDI-based to Guitar-Pro-based
rendering. The README still claimed an old pipeline was "preserved... for
reference" in a directory that didn't exist, an unused Python venv remained
on disk, and `package.json` referenced a script file that no longer existed.

### III. Bootstrap/entry files wire dependencies only

Application entry points (e.g. a client `index.ts`, a server `index.ts`)
are limited to: reading config, constructing dependencies, and starting the
app. Business logic, DOM/transport glue, and persistence concerns each live
in their own module with a single responsibility, imported by the entry
point — never defined inline in it.

*Rationale*: sync-scroll's `client/src/index.ts` (398 lines) mixed Alpine
wiring, sessionStorage persistence, a ResizeObserver-driven density
checker, SVG loading, and app boot in one file with no internal boundaries.

### IV. Dispatch surfaces are decomposed by concern, not left as one switch

Large message/event dispatchers (e.g. a WebSocket message handler) route to
named handler functions or methods, one per message/event type. Each
handler is independently readable without scrolling through unrelated
cases. Duplicated logic across cases (e.g. two cases that both rebuild a
snapshot, save it, and sync three UI refs) is extracted, not copy-pasted.

*Rationale*: sync-scroll's client `createMessageHandler` was a 300-line
switch over 20 message types in one function; `session-created` and
`session-joined` duplicated ~15 lines of identical logic verbatim. The
server's equivalent (`MessageRouter`) already followed this principle
correctly and is the model to replicate.

### V. Check Library Idioms Before Building Custom Mechanism

Before implementing a custom mechanism to solve a problem in a concern
already owned by a library the project depends on, check whether that
library has a built-in, idiomatic way to solve it. Reaching for a hand-
built solution without checking is treated the same as introducing an
abstraction the codebase doesn't need — it should be surfaced as a
question ("does alphaTab already do this?") before being built, not
discovered as duplicated work later.

*Rationale*: sync-scroll's tab-scroll cursor was a hand-built overlay
reconstructed from a separately computed `LayoutMap`, because it wasn't
known that alphaTab's playback module already ships a native cursor
(`.at-cursor-bar`/`.at-cursor-beat`) derived from the same render pass as
the staff. That mismatch between the overlay and the staff was a real,
recurring bug class — one that the live-rendering pivot eliminated
structurally by using alphaTab's built-in cursor instead of reconciling
against one.

### VI. Named Types and Shared Logic Over Inline Duplication

Favor named, exported types over inline type literals. If a type is used
in more than one place, it must be a named type with a single source of
truth — not independently retyped at each usage site, even if the
inline shapes happen to match today.

The same holds for logic and constants. A function, algorithm or constant
needed by more than one workspace package (client, server, pipeline) lives
once in `packages/shared` and is imported by each; within a package it
lives in one module. A comment asserting two copies "can't drift apart" is
not a substitute for there being one copy.

*Rationale*: `Participant.selectedPart` and the `part-select` wire
message's `part` field were both hand-typed as `number | 'lyrics' | null`
independently. Nothing enforced they stayed in sync — a future change to
one could silently drift from the other, since structurally-identical
inline types give TypeScript no way to flag the mismatch. Surfaced during
an `/ardd-critique` pass, not by a compile error. The 1.8.0 extension to
logic came from the 2026-11-28 code audit: the pipeline's
`extractSyllablesFromRawLine` and the client's `walkLyricBeatsFromRawLine`
were byte-for-byte copies whose docblocks each claimed the code was shared
so the two "can't drift" — and two syllable-to-line mappers had already
drifted on past-the-end behavior.

### VII. Test-First Development

Every code change — client, server, and shared packages alike — is preceded
by a test that exercises the behavior being added or changed, written and
confirmed to fail before any implementation code is written. A task without
a test requirement is the exception (e.g. a pure research/decision task or
a documentation-only change), not the default; when in doubt, write the
test. This applies to the whole codebase, not just new features — there is
no carve-out for existing modules to remain untested indefinitely.

*Rationale*: `/ardd-implement`'s own task-execution rules already assumed
this ("write and fail the test before any implementation begins"), but no
constitution principle actually backed that assumption — until this
amendment, nothing in this document required a test runner to exist at
all. That gap was concrete, not theoretical: implementing the Spotlight-mode
feature (`plan-lobby-cursor-modes-2026-07-03.md`) hit a task requiring a
scripted test with no test runner, no `*.test.ts` file, and no WS test
harness anywhere in the repo to write it against — every prior "tested"
handler had only ever been verified manually. This principle closes that
gap going forward and named the standing violation it created at the time
(1.3.0): the then-missing coverage across `client`, `packages/shared`, and
all of `server` except one handler was treated as a real, present violation,
not a grandfathered condition. That gap has since been closed — as of the
2026-11-28 audit nearly every module has a sibling test — and the remaining
untested modules are tracked as ordinary violations.

### VIII. Config via `.env`, Synced by Example

Application config values (ports, feature flags, external URLs, and any
future secrets) are read from a single `.env` file per app/package that
needs one — not scattered `process.env.X ?? <inline default>` calls
treated as the source of truth with no single file a developer can
inspect for the full set. `.env` is git-ignored: it may eventually hold
real secrets (e.g. once a public-deployment posture is pursued), and a
config file that mixes committed and secret values invites a leak the
moment one more key is added carelessly. A companion `.env.example` is
committed and kept in lockstep: every key in `.env` has a matching key in
`.env.example`, populated with a sensible default for a non-secret value
or an obvious placeholder for a secret one — never a real secret value. A
lint check enforces the two files have the same key shape (same keys
present, neither missing any the other has), run both pre-commit and in
CI, so a key added to one and forgotten in the other fails loudly instead
of silently drifting. CI has no `.env`, so there the check compares each
`.env.example` against the keys that app's config module actually reads —
a check that passes trivially because a file is absent does not satisfy
this principle. Only the config module reads `process.env`; CLIs and
scripts get config through it too.

*Rationale*: config values (server's `PORT`/`CATALOG_ROOT`/
`HOST_REASSIGN_GRACE_MS`/`REQUIRE_SONG_CONSENT`, client's
`VITE_BACKEND_PORT`) are currently set ad hoc via shell env-var prefixes
scattered across `playwright.config.ts`'s `webServer` commands and
`package.json` scripts, with no single file holding the full set. This
already produced a real, silent bug this session: `VITE_BACKEND_PORT=6081`
prefixed only the `build` half of a `build && preview` shell command —
env-var prefixes don't carry across `&&` — so the `preview` process
silently re-read `vite.config.ts` with the var unset, falling back to the
wrong backend port for its `/catalog` proxy, with no error surfaced
anywhere; it only showed up as a test rendering nothing. A single,
inspectable `.env` per app, with a lint-enforced example file, closes
exactly this class of drift going forward — a scattered, inline-default
config surface is a config-specific instance of Principle I's single-
source-of-state requirement. The 1.8.0 CI clause came from the 2026-11-28
audit: the parity check ran pre-commit only, and would have passed
vacuously in CI because the script returns clean when `.env` is absent.

### IX. Validate at the Trust Boundary

Every inbound WebSocket message and HTTP request body is checked at
runtime against its named shared type, once, at the boundary (`dispatch`
or the route), before any handler sees it; handlers may assume their input
is well-formed and never store or broadcast an unchecked value. A
filesystem path built from user input is built only from values that pass
an allow-list validator (e.g. a slug pattern such as `^[a-z0-9-]+$`, with
reserved names refused) — a reject-list of "bad" characters is not
sufficient for a path — and the resolved path is confirmed to stay under
its intended root. User-supplied identifiers that select a resource (a
catalogue id in a URL) decide where that resource is written, and are
checked to exist first. A secret the running configuration depends on
(e.g. a cookie-signing key when accounts are enabled) is required at boot:
the server refuses to start with it empty or too short rather than
signing with a default.

*Rationale*: the app became publicly reachable and began parsing
attacker-supplied `.gp` uploads (1.5.0, 1.6.0), but validation was still
per-handler and reject-list based. The 2026-11-28 audit found a catalogue
slug of `../x` passed `validateField` into `mkdirSync`, uploads were
written to the public default catalogue whatever catalogue the URL named,
`SESSION_COOKIE_SECRET` defaulted to `''` (making ownership-granting invite
tokens forgeable when unset), and most WS setters broadcast raw values
from a `JSON.parse` cast.

### X. Whoever Subscribes Disposes

Every subscription, timer, observer, event listener or animation frame is
created by an owner that keeps its disposer and releases it when the owner
is torn down. A module that sets such things up returns (or stores) a
single `dispose()` covering all of them. Anything that can be rebuilt at
runtime (an engine, renderer or overlay recreated on song/part/view
change) has a test that rebuilds it and asserts the old instance's
side effects stop.

*Rationale*: the 2026-11-28 audit found `ensurePlaybackEngine` discarded
both a `clientStore.subscribe` result and a 1 s `setInterval` handle, so
every engine rebuild (song, part, source or view change) left the old
closures running — still sending tick reports and seeking a destroyed
alphaTab instance — while the lyrics overlay, built with disposers, cleaned
up correctly. The difference was whether the author happened to keep the
handle; this makes it a rule.

## Quality Standards

- A report of test-suite results that describes them as "green"/"passing"
  must state which tiers actually ran and name any tier that is currently
  known-red — a claim of overall success while a whole tier is silently
  excluded overstates coverage (feedback-e2e-suite-red-on-main-7b3f F002).
- CI runs every test tier and lint check the repo contains (each
  package's unit tests, component tests, e2e, script tests, typecheck,
  env parity), or the README names each tier CI excludes and why. Every
  source language is typechecked in `check` — including `.svelte` files
  (`svelte-check`), not only `.ts`.
- A `package.json`'s declared `name` and `scripts` must match the actual
  package and files on disk. A stale script entry is treated as a bug, not
  background noise.
- No vendored third-party code carries its own nested `.git` directory. If
  a dependency must be vendored, its provenance is recorded in a README
  note and it is committed as plain files, or it is added as a real git
  submodule — never silently nested.
- Component/handler references that must survive across a reactive
  framework's lifecycle hooks are documented at the point of definition,
  not left as a bare comment warning future readers not to break them.
- Client code uses Svelte 5 runes. New components, new `.svelte.ts`
  modules, and any component substantially rewritten use `$props`,
  `$state`, `$derived` and `$effect` (with `.svelte.ts` modules for shared
  reactive state); new code never adds legacy-mode syntax (`export let`,
  `$:`, `on:` directives, `<slot>`). Existing legacy-mode code is migrated
  when a change touches it substantially, not in one big-bang pass, and a
  migrated component is converted whole — never half runes, half `$:`.

## Development Workflow

1. New features go through ArDD: refine the relevant artifact(s) before
   writing code, run `/ardd-status` before planning, plan, then implement.
2. Each feature's task list declares which artifacts it depends on, per
   ArDD's task format — keeping context loading scoped per task.

## Governance

This constitution supersedes all other practices documented in the
repository. Amendments require:

1. A written rationale explaining why the current principle is insufficient.
2. An updated Sync Impact Report (prepended as an HTML comment).
3. Version increment per semantic versioning: MAJOR for principle removal or
   redefinition; MINOR for new principle or material expansion; PATCH for
   clarifications or wording fixes.
4. `last_updated` date updated in frontmatter.

**Version**: 1.8.0 | **Ratified**: 2026-06-30 | **Last Amended**: 2026-11-28
