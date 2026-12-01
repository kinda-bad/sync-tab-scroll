---
status: planned      # done directly (#72–#83 and audit/* branches), no plan file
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
- [x] F001 **Path traversal through the catalogue slug.** `validateField`
  doesn't reject `/`, `\` or `..`, so a slug like `../x` reaches
  `mkdirSync(path.join(catalogRoot, slug))`. Any signed-in user can create
  directories outside the volume. Add an allow-list `validateSlug`
  (`^[a-z0-9-]+$`, with `default` reserved). Use it for the slug, and for
  artist/title before `buildStagedFilename`. (audit §1 B1)
  [artifacts: infrastructure]
  Done (#73, merged 2026-11-29).
- [x] F002 **Uploads ignore the target catalogue.** A song is written to
  `catalogRoot/<songSlug>`, which is the public `default` catalogue, whatever
  `:catalogueId` says. It also overwrites any same-slug song there. The test
  asserts the wrong path. Write to `catalogRoot/<catalogueId>/<songSlug>` after
  checking the catalogue exists, and fix the test. (audit §1 B2)
  [artifacts: infrastructure, pipeline]
  Done (#73, merged 2026-11-29).
- [x] F003 **An empty `SESSION_COOKIE_SECRET` is accepted.** It defaults to `''`,
  so with accounts on, invite tokens and the OAuth tx cookie can be forged.
  Fail at boot when `DATABASE_URL` is set and the secret is empty or short.
  (audit §1 B3) [artifacts: infrastructure]
  Done (#73, merged 2026-11-29).
- [x] F004 **Every engine rebuild leaks a store subscription and a 1 s
  interval.** Old closures keep sending tick reports and running drift
  correction against a destroyed `api`. Store both disposers and call them in
  `destroyEngine`. Add a ct test that rebuilds the engine and counts tick
  reports. (audit §1 B4) [artifacts: ui]
  Done (#76, merged 2026-11-29).
- [x] F005 **Esc never closes a modal in real use.** The panel stops keydown,
  focus never enters the modal, and the ct test hides this by focusing the
  backdrop. There's no focus trap or restore. Move `Modal.svelte` to native
  `<dialog>`/`showModal()` with its `cancel` event, and press Esc from inside
  the dialog in the test. (audit §1 B5) [artifacts: ui]
  Done (#77, merged 2026-11-29). The Modal opens with `show()`, not
  `showModal()`, so the Bar stays usable (ui.md). Esc is handled from inside
  the dialog. There is no focus trap and no `aria-modal`.
- [x] F006 **WS input isn't validated at the trust boundary.** Parsed frames are
  cast to `ClientMessage`, and most setters store and broadcast raw values.
  Add one runtime guard per message type in `dispatch` before any handler.
  (audit §1 B6) [artifacts: infrastructure, datamodel]
  Done (#73, merged 2026-11-29).

## Server structure
- [x] F007 **`HandlerContext.catalog` is a mutable side-channel (Principle I).**
  Replace it with a `CatalogStore` (`get()`, `rescan()`) alongside
  `SessionStore`, and move `visibleCatalog` into it or into its own module.
  Keep `catalog-loader` a pure scan. (audit §2 I-a, §3 M3)
  [artifacts: infrastructure]
  Done (#75, merged 2026-11-29).
- [x] F008 **Handler boilerplate repeats.** Extract `withHostSession`,
  `broadcastSessionState` and a `runStopFlow` (three inlined stop
  transitions). Have `runStartFlow` set `serverTimestamp` itself, since
  `ready-set` doesn't today. (audit §3 M2) [artifacts: infrastructure]
  Done (#75, merged 2026-11-29).
- [x] F009 **HTTP plumbing is copied across the three route files.** Add an
  `http-util.ts` with `json`, `fail`, a size-capped `readJsonBody` and
  `requireOwner`. (audit §3 M1)
  Done (#73, merged 2026-11-29).
- [x] F010 **`server.ts` is more than wiring (Principle III).** Move the WS
  frame parse, upgrade auth and the playback tick loop into their own modules.
  (audit §2 III)
  Done (#75, merged 2026-11-29).
- [x] F011 **Server organization.** Move `HandlerContext` out of `handlers/`,
  group routes and session-domain modules into folders, and make route `ctx`
  required so production code has no `if (ctx)` branches.
  (audit §3 M4)
  Done (#75, merged 2026-11-29).
- [x] F012 **Server test gaps (Principle VII).**
  - Add a `never` exhaustiveness check and a test for `dispatch.ts`.
  - Add tests for `auth/cookies.ts` sign/verify, `auth/providers.ts` and
    `accounts/factory.ts`.
  - Rename `start-negotiation.test.ts`, which is named after a module that
    doesn't exist.

  (audit §2 VII)
  Done (#75, merged 2026-11-29).
- [x] F013 **Server small items.**
  - `SessionStore` normalizes the session code inconsistently, and handlers
    mutate `Session` objects in place.
  - `scryptSync` and sync `fs` calls run in the request path.
  - The session cookie hard-codes `secure: true`.
  - `OAuthProvider` names two different things.
  - `set-catalogue-owner.ts` reads `process.env` directly (Principle VIII).
  - `catalogue.json`'s shape has three definitions (Principle VI).

  (audit §3 Low, §2 VI/VIII)
  Mostly done (#75, merged 2026-11-29). The rest is done on branch
  audit/server-leftovers: session writes go through `SessionStore` mutators
  (a source scan test guards it), unlock uses async scrypt, and the catalog
  scan and `recordConsent` are async.

## Client core
- [x] F014 **`ensurePlaybackEngine` is about 700 lines.** Extract the
  full-lyrics sheet, the beat-widget driver, the horizontal fit and the
  session-sync binding, each returning `dispose()`, and drop the
  pass-through `setEngineX` functions. (audit §3 H1) [artifacts: ui]
  Done (#76, merged 2026-11-29).
- [x] F015 **Ten copy-pasted `*-preference.ts` modules, and preferences have
  no single source (Principle I).**
  - Replace them with one persisted-preference factory, written with runes
    per constitution 1.7.0.
  - Make it guard storage the same way for every preference.
  - Have the engine and overlay subscribe to it instead of reading
    localStorage.
  - Delete the `persist` + `setEngine` pairs and the three-way copy of
    lyrics visibility.

  (audit §3 H2, §2 I-b) [artifacts: ui, datamodel]
  Done (#76, merged 2026-11-29).
- [x] F016 **Store-derived state is recomputed in each component.** Export
  derived values for `selfParticipant`, `isHost`, `selectedSong`, `partNames`
  and `isRunning`, and use them everywhere. (audit §3 H4)
  Done (#76, merged 2026-11-29).
- [x] F017 **`ws-client.ts` dispatches through one if/else chain (Principle
  IV).** Use a per-type handler map. The reset-to-landing block is copied in
  four places: export `initialClientState`/`resetToLanding` from the store.
  (audit §2 IV)
  Done (#76, merged 2026-11-29).
- [x] F018 **Client small items.**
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
  Done (#76, merged 2026-11-29).
- [x] F019 **`client/src` is a flat folder of 144 entries.** Group it into
  `preferences/`, `lyrics/`, `playback/` and `session/`, keeping tests next to
  their modules. (audit §3 M4)
  Done (branch refactor/client-folders): also `tab/`, `catalog/`, `account/`
  and `ui/`. `playback/` and `session/` import each other, as do `playback/`
  and `lyrics/`.

## Client UI
- [x] F020 **`App.svelte` acts as a controller (Principle III).** Move the WS
  sends into `session-actions.ts`, the engine and orientation reactions into a
  binding module, and the join-code chip into a component. (audit §2 III)
  Done (#77, merged 2026-11-29).
- [x] F021 **Settings markup is duplicated.** Add `ToggleButton`,
  `SettingSection hostOnly` and `MeasureField` components. Drop the local
  preference copies in AudioTab, ViewTab and LyricsTab, and drop LyricsTab's
  re-derived `tickerAvailable`. (audit §3 M6, Low)
  Done (#77, merged 2026-11-29).
- [x] F022 **`AuthoringModal.svelte`.**
  - Move fetch/XHR into `authoring-api.ts`.
  - Use `TextInput` for labeled fields.
  - Remove the undefined `--bg-alt` token.
  - Fix the invalid `<ul>` children.

  (audit §3 M7)
  Done (#77, merged 2026-11-29).
- [x] F023 **CSS layering.**
  - Move the alphaTab cursor and lyrics overlay rules out of `motifs.css`.
  - Add `--z-*` and type-size tokens.
  - Remove dead `var()` fallbacks and the three `max-height` values in
    `Modal.svelte`.
  - Remove `HorizontalViewSetting`'s copied styles.

  (audit §3 M8, Low) [artifacts: brand]
  Done (#77, merged 2026-11-29).
- [x] F024 **Svelte idiom and typecheck.**
  - Define one `SettingsSection` type and derive `MenuSection` from it.
  - Fix the two `on:` directives in `SongPartModal`.
  - Convert touched components to runes (constitution 1.7.0).
  - Add `svelte-check` to the client's `check`, since `.svelte` files are
    never typechecked today.

  (audit §3 M5, §2 VI/VII)
  Done (#77, merged 2026-11-29).
- [x] F025 **`RecordingDriftHarness.svelte` copies the alphaTab setup.** Export
  a settings factory from `tab-renderer.ts`. (audit §3 Low)
  Done (#77, merged 2026-11-29).

## Shared, pipeline and tooling
- [x] F026 **Cross-package logic is copied.** The pipeline's
  `extractSyllablesFromRawLine` and the client's `walkLyricBeatsFromRawLine`
  are identical, and the two syllable-to-line mappers differ at past-the-end.
  Move both into `packages/shared`. (audit §3 H3) [artifacts: pipeline]
  Done (#74, merged 2026-11-29).
- [x] F027 **Shared types (Principle VI).**
  - Name `PlaybackSource`, `PlaybackAction` and `PlaybackStatus`.
  - Split `shared/src/index.ts` into account, session and catalog modules,
    with `index.ts` as a barrel only.
  - Break the `messages.ts` ↔ `index.ts` import cycle.

  (audit §2 VI) [artifacts: datamodel]
  Done (#74, merged 2026-11-29).
- [x] F028 **CLI entry boilerplate is copied 5 times and breaks on paths with
  spaces.** Add a `runCli(main)` helper using `pathToFileURL`. Make the
  pipeline's `bin`/shebangs consistent. (audit §3 Low)
  Done (#74, merged 2026-11-29).
- [x] F029 **The vendored `alphaTab.worker.js` is v1.8.3, unpatched, has no
  provenance note, and backs only a fallback.** Delete it and the
  `scriptFile` lines. Record where `font/` and `soundfont/` came from. (audit
  §3 M10, §2 Quality Standards) [artifacts: infrastructure]
  Done (#74, merged 2026-11-29).
- [x] F030 **`tools/`.**
  - Add a README with requirements for `catalog-patches/`.
  - Point the Sweetness recipe at `gp-replace-raw-line.py` and delete
    `sweetness-patch-gp.py`.
  - Import the pipeline through its package entry in `rebuild-lrc.ts`.

  (audit §3 Low)
  Done (#74, merged 2026-11-29).
- [x] F031 **CI skips tiers (Principle VII, VIII).**
  - Run the `packages/shared` tests.
  - Run `scripts/check-env-parity.test.mjs`.
  - Run the env-parity check in CI mode.
  - Run e2e, or name it as excluded with the reason.

  (audit §2 VII/VIII)
  Done (#74, merged 2026-11-29).
- [x] F032 **Stale docs (Principle II).**
  - `README.md`: the "no upload mechanism" claim, the frozen test counts, the
    test table, and the ArDD badge version.
  - The `[owner]` links in `CLAUDE.md` and `WORKFLOW.md`.
  - `infrastructure.md` cites line numbers; cite symbols instead.
  - Re-run `/ardd-defects`, last verified 2026-07-23.

  (audit §2 II)
  Done: the doc fixes in #74 (merged 2026-11-29), and `/ardd-defects` re-run
  on branch docs/defects-rerun-2026-11-29 (52 open defects recorded).
- [x] F033 **Repo hygiene.**
  - `.dockerignore` misses `catalog-originals/`, `tools/` and `docs/`.
  - Delete the stray root file `0`.
  - Archive the superseded `design-user-accounts` drafts, or state the
    exemption (see F034).

  (audit §3 Low)
  Done (#74, merged 2026-11-29).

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

## Follow-ups found while fixing (2026-11-29)
- [x] F035 **Uploads made before #73 sit in the public `default`
  catalogue.** F002 fixed the write path, not songs already written. Check
  the prod volume for uploaded songs at `catalogRoot/<songSlug>` and move them
  into their intended catalogue. [artifacts: infrastructure]
  Checked 2026-11-29, nothing to move. The only top-level song on the volume,
  `muse-supermassive-black-hole`, is also at the top level of the private
  catalog repo. It arrived by tar upload, so it is public on purpose.
- [x] F036 **Song ids can now repeat across catalogues.** With uploads going
  to `<catalogueId>/<songSlug>`, two catalogues can hold the same song slug.
  Decide whether song ids are catalogue-scoped and check every lookup by song
  id. [artifacts: datamodel]
  Done (branch audit/server-leftovers): ids are global, so the upload
  route answers 409 for a slug used by any catalogue. The 409 does reveal that
  the slug exists, even in a locked catalogue. Catalogue-scoped ids would
  avoid that.
- [x] F037 **AuthoringModal's slug check doesn't match the server.** Use the
  shared `isValidCatalogueSlug` for its inline feedback.
  Done (branch audit/client-leftovers): `catalogueSlugError` in `ui/input-validation.ts`.
- [x] F038 **Artists with a hyphen are mis-parsed** from staged filenames.
  This predates the audit. [artifacts: pipeline]
  Done (branch audit/server-leftovers): the upload route passes the submitted
  artist and title through. The CLI still reads them from the filename.
- [x] F039 **`tools/timing/*.ts` still import pipeline `src/` by relative
  path.** Import through the package entry, as `rebuild-lrc.ts` now does.
  Done (branch audit/client-leftovers).
- [x] F040 **`StartNegotiationModals` and `PeopleTab` are still in legacy
  Svelte syntax.** Convert them to runes when next touched (constitution
  1.7.0).
  Done (branch audit/client-leftovers).
- [x] F041 **Menu's phone page is not a native `<dialog>`**, unlike `Modal`.
  Done (branch audit/client-leftovers): one native `<dialog>` opened with
  `show()`. It keeps `aria-modal` and the Tab trap on phone, as ui.md requires,
  and it doesn't reuse `Modal.svelte`, because the phone page sits above the Bar.
- [x] F042 **`set-catalogue-owner` now needs `SESSION_COOKIE_SECRET`** when
  `DATABASE_URL` is set, because it goes through `loadConfig`. Document it in
  the README's command, or exempt the CLI from the secret check.
  Done (branch audit/server-leftovers): `loadCliDatabaseUrl` in `config.ts`.
- [x] F043 **Catalogue unlock: hash length and corrupt hashes.** A non-hex
  hash used to accept any key, and a short hash accepted guessable keys. Both
  are fixed on branch audit/server-leftovers. Left: nothing validates
  `catalogue.json` when the catalog is loaded. Rejecting a malformed record
  there would surface it to the operator instead of failing silently.
  Done (branch fix/validate-catalogue-json): `parseCatalogueRecord` in the
  pipeline validates the record. The loader and key rotation both use it, and
  the loader skips and logs a bad record. Both prod records pass (checked).

## Closed 2026-11-30

Every item above was fixed and merged, mostly in #72–#83, so this file is
closed without a plan file of its own. Small leftovers, still open:

- `catalog-static.ts` and `client-static.ts` call `existsSync`/`statSync`
  synchronously on every request.
- The `extract-lyrics` CLI still parses the artist from the filename
  (F038 fixed only the upload route).

User decisions still open:

- **Song-id 409 leak** (F036): the upload's 409 reveals that a slug exists,
  even in a locked catalogue. Catalogue-scoped ids would avoid it.
- **Modal focus trap** (F005): `Modal.svelte` opens with `show()` and has
  no focus trap and no `aria-modal`.
- **Legacy Svelte syntax** (F040): whether to convert what's left to runes.
