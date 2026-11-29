---
status: open
created: 2026-11-28
plan: null
---

# Feedback

From a code audit of main at 484da56 on 2026-11-28. The audit covered SOLID,
DRY, simplicity, idiomatic usage, code organization and adherence to the
constitution (v1.6.2). The full evidence, with `file:line` references for
every item, is in `.project/audit-2026-11-28.md`, and each item below cites
its section there. No test tiers were run during the audit.

Ordering (owner direction, 2026-11-28): land the constitution amendments
(F034) first, so the code changes follow them.

## Bugs
- [ ] F001 **Path traversal through the catalogue slug.** `validateField`
  doesn't reject `/`, `\` or `..`, so a slug like `../x` reaches
  `mkdirSync(path.join(catalogRoot, slug))`. Any signed-in user can create
  directories outside the volume. Add an allow-list `validateSlug`
  (`^[a-z0-9-]+$`, with `default` reserved). Use it for the slug, and for
  artist/title before `buildStagedFilename`. (audit §1 B1)
  [artifacts: infrastructure]
- [ ] F002 **Uploads ignore the target catalogue.** A song is written to
  `catalogRoot/<songSlug>`, which is the public `default` catalogue, whatever
  `:catalogueId` says. It also overwrites any same-slug song there. The test
  asserts the wrong path. Write to `catalogRoot/<catalogueId>/<songSlug>` after
  checking the catalogue exists, and fix the test. (audit §1 B2)
  [artifacts: infrastructure, pipeline]
- [ ] F003 **An empty `SESSION_COOKIE_SECRET` is accepted.** It defaults to `''`,
  so with accounts on, invite tokens and the OAuth tx cookie can be forged.
  Fail at boot when `DATABASE_URL` is set and the secret is empty or short.
  (audit §1 B3) [artifacts: infrastructure]
- [ ] F004 **Every engine rebuild leaks a store subscription and a 1 s
  interval.** Old closures keep sending tick reports and running drift
  correction against a destroyed `api`. Store both disposers and call them in
  `destroyEngine`. Add a ct test that rebuilds the engine and counts tick
  reports. (audit §1 B4) [artifacts: ui]
- [ ] F005 **Esc never closes a modal in real use.** The panel stops keydown,
  focus never enters the modal, and the ct test hides this by focusing the
  backdrop. There's no focus trap or restore. Move `Modal.svelte` to native
  `<dialog>`/`showModal()` with its `cancel` event, and press Esc from inside
  the dialog in the test. (audit §1 B5) [artifacts: ui]
- [ ] F006 **WS input isn't validated at the trust boundary.** Parsed frames are
  cast to `ClientMessage`, and most setters store and broadcast raw values.
  Add one runtime guard per message type in `dispatch` before any handler.
  (audit §1 B6) [artifacts: infrastructure, datamodel]

## Server structure
- [ ] F007 **`HandlerContext.catalog` is a mutable side-channel (Principle I).**
  Replace it with a `CatalogStore` (`get()`, `rescan()`) alongside
  `SessionStore`, and move `visibleCatalog` into it or into its own module.
  Keep `catalog-loader` a pure scan. (audit §2 I-a, §3 M3)
  [artifacts: infrastructure]
- [ ] F008 **Handler boilerplate repeats.** Extract `withHostSession`,
  `broadcastSessionState` and a `runStopFlow` (three inlined stop
  transitions). Have `runStartFlow` set `serverTimestamp` itself, since
  `ready-set` doesn't today. (audit §3 M2) [artifacts: infrastructure]
- [ ] F009 **HTTP plumbing is copied across the three route files.** Add an
  `http-util.ts` with `json`, `fail`, a size-capped `readJsonBody` and
  `requireOwner`. (audit §3 M1)
- [ ] F010 **`server.ts` is more than wiring (Principle III).** Move the WS
  frame parse, upgrade auth and the playback tick loop into their own modules.
  (audit §2 III)
- [ ] F011 **Server organization.** Move `HandlerContext` out of `handlers/`,
  group routes and session-domain modules into folders, and make route `ctx`
  required so production code has no `if (ctx)` branches.
  (audit §3 M4)
- [ ] F012 **Server test gaps (Principle VII).**
  - Add a `never` exhaustiveness check and a test for `dispatch.ts`.
  - Add tests for `auth/cookies.ts` sign/verify, `auth/providers.ts` and
    `accounts/factory.ts`.
  - Rename `start-negotiation.test.ts`, which is named after a module that
    doesn't exist.

  (audit §2 VII)
- [ ] F013 **Server small items.**
  - `SessionStore` normalizes the session code inconsistently, and handlers
    mutate `Session` objects in place.
  - `scryptSync` and sync `fs` calls run in the request path.
  - The session cookie hard-codes `secure: true`.
  - `OAuthProvider` names two different things.
  - `set-catalogue-owner.ts` reads `process.env` directly (Principle VIII).
  - `catalogue.json`'s shape has three definitions (Principle VI).

  (audit §3 Low, §2 VI/VIII)

## Client core
- [ ] F014 **`ensurePlaybackEngine` is about 700 lines.** Extract the
  full-lyrics sheet, the beat-widget driver, the horizontal fit and the
  session-sync binding, each returning `dispose()`, and drop the
  pass-through `setEngineX` functions. (audit §3 H1) [artifacts: ui]
- [ ] F015 **Ten copy-pasted `*-preference.ts` modules, and preferences have
  no single source (Principle I).**
  - Replace them with one persisted-preference factory, written with runes
    per constitution 1.7.0.
  - Make it guard storage the same way for every preference.
  - Have the engine and overlay subscribe to it instead of reading
    localStorage.
  - Delete the `persist` + `setEngine` pairs and the three-way copy of
    lyrics visibility.

  (audit §3 H2, §2 I-b) [artifacts: ui, datamodel]
- [ ] F016 **Store-derived state is recomputed in each component.** Export
  derived values for `selfParticipant`, `isHost`, `selectedSong`, `partNames`
  and `isRunning`, and use them everywhere. (audit §3 H4)
- [ ] F017 **`ws-client.ts` dispatches through one if/else chain (Principle
  IV).** Use a per-type handler map. The reset-to-landing block is copied in
  four places: export `initialClientState`/`resetToLanding` from the store.
  (audit §2 IV)
- [ ] F018 **Client small items.**
  - `correctDrift` takes 7 positional parameters, and its test-only projection
    path should go or be justified.
  - The `LyricsOverlay` interface forces no-op stubs (ISP).
  - Per-event `clientStore` progress updates re-run every subscriber.
  - The "last index at or before" scan is written 6 times.
  - `TICKS_PER_QUARTER` is duplicated.
  - Some doc comments are misplaced.
  - The `Theme` type is in an odd place.
  - Some event shapes are typed inline.

  (audit §3 M9, Low)
- [ ] F019 **`client/src` is a flat folder of 144 entries.** Group it into
  `preferences/`, `lyrics/`, `playback/` and `session/`, keeping tests next to
  their modules. (audit §3 M4)

## Client UI
- [ ] F020 **`App.svelte` acts as a controller (Principle III).** Move the WS
  sends into `session-actions.ts`, the engine and orientation reactions into a
  binding module, and the join-code chip into a component. (audit §2 III)
- [ ] F021 **Settings markup is duplicated.** Add `ToggleButton`,
  `SettingSection hostOnly` and `MeasureField` components. Drop the local
  preference copies in AudioTab, ViewTab and LyricsTab, and drop LyricsTab's
  re-derived `tickerAvailable`. (audit §3 M6, Low)
- [ ] F022 **`AuthoringModal.svelte`.**
  - Move fetch/XHR into `authoring-api.ts`.
  - Use `TextInput` for labeled fields.
  - Remove the undefined `--bg-alt` token.
  - Fix the invalid `<ul>` children.

  (audit §3 M7)
- [ ] F023 **CSS layering.**
  - Move the alphaTab cursor and lyrics overlay rules out of `motifs.css`.
  - Add `--z-*` and type-size tokens.
  - Remove dead `var()` fallbacks and the three `max-height` values in
    `Modal.svelte`.
  - Remove `HorizontalViewSetting`'s copied styles.

  (audit §3 M8, Low) [artifacts: brand]
- [ ] F024 **Svelte idiom and typecheck.**
  - Define one `SettingsSection` type and derive `MenuSection` from it.
  - Fix the two `on:` directives in `SongPartModal`.
  - Convert touched components to runes (constitution 1.7.0).
  - Add `svelte-check` to the client's `check`, since `.svelte` files are
    never typechecked today.

  (audit §3 M5, §2 VI/VII)
- [ ] F025 **`RecordingDriftHarness.svelte` copies the alphaTab setup.** Export
  a settings factory from `tab-renderer.ts`. (audit §3 Low)

## Shared, pipeline and tooling
- [ ] F026 **Cross-package logic is copied.** The pipeline's
  `extractSyllablesFromRawLine` and the client's `walkLyricBeatsFromRawLine`
  are identical, and the two syllable-to-line mappers differ at past-the-end.
  Move both into `packages/shared`. (audit §3 H3) [artifacts: pipeline]
- [ ] F027 **Shared types (Principle VI).**
  - Name `PlaybackSource`, `PlaybackAction` and `PlaybackStatus`.
  - Split `shared/src/index.ts` into account, session and catalog modules,
    with `index.ts` as a barrel only.
  - Break the `messages.ts` ↔ `index.ts` import cycle.

  (audit §2 VI) [artifacts: datamodel]
- [ ] F028 **CLI entry boilerplate is copied 5 times and breaks on paths with
  spaces.** Add a `runCli(main)` helper using `pathToFileURL`. Make the
  pipeline's `bin`/shebangs consistent. (audit §3 Low)
- [ ] F029 **The vendored `alphaTab.worker.js` is v1.8.3, unpatched, has no
  provenance note, and backs only a fallback.** Delete it and the
  `scriptFile` lines. Record where `font/` and `soundfont/` came from. (audit
  §3 M10, §2 Quality Standards) [artifacts: infrastructure]
- [ ] F030 **`tools/`.**
  - Add a README with requirements for `catalog-patches/`.
  - Point the Sweetness recipe at `gp-replace-raw-line.py` and delete
    `sweetness-patch-gp.py`.
  - Import the pipeline through its package entry in `rebuild-lrc.ts`.

  (audit §3 Low)
- [ ] F031 **CI skips tiers (Principle VII, VIII).**
  - Run the `packages/shared` tests.
  - Run `scripts/check-env-parity.test.mjs`.
  - Run the env-parity check in CI mode.
  - Run e2e, or name it as excluded with the reason.

  (audit §2 VII/VIII)
- [ ] F032 **Stale docs (Principle II).**
  - `README.md`: the "no upload mechanism" claim, the frozen test counts, the
    test table, and the ArDD badge version.
  - The `[owner]` links in `CLAUDE.md` and `WORKFLOW.md`.
  - `infrastructure.md` cites line numbers; cite symbols instead.
  - Re-run `/ardd-defects`, last verified 2026-07-23.

  (audit §2 II)
- [ ] F033 **Repo hygiene.**
  - `.dockerignore` misses `catalog-originals/`, `tools/` and `docs/`.
  - Delete the stray root file `0`.
  - Archive the superseded `design-user-accounts` drafts, or state the
    exemption (see F034).

  (audit §3 Low)

## Reconsidered decisions
- [x] F034 **Constitution amendments (audit §4 items 1–7).**
  - PATCH: correct the stale VII and VIII text.
  - New principle: Validate at the Trust Boundary.
  - New principle: Whoever Subscribes Disposes.
  - Extend VI to shared logic.
  - Clarify Principle I to allow narrow single-writer stores and require one
    persisted-preference factory.
  - New Quality Standard: CI runs every tier, `.svelte` files are
    typechecked, and VIII's CI check is enforceable.
  - Say how Principle II treats `.project/` history.

  Item 8 (Svelte runes) already landed as 1.7.0. [artifacts: constitution]
  Done (branch docs/code-audit-2026-11-28): constitution 1.8.0 (Principles
  IX, X; I, II, VI, VIII expanded; CI Quality Standard; VII/VIII text fixed).
