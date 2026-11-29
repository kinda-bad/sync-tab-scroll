# Defects

_Last verified: 2026-11-29_ — a point-in-time snapshot; any claim below
can be invalidated by a subsequent commit, and a stale-looking report is
expected, not a bug, until the next `/ardd-defects` run.

Checked against `main` at `6c930ac` (after the 2026-11-28/29 audit, PRs
#72–#82). The previous run (2026-07-23) recorded no open defects, so
nothing was carried forward or closed by reconciliation; every entry below
is new. 52 defects: datamodel 7, infrastructure 18, ui 14, pipeline 3,
brand 5, constitution 5.

## datamodel.md

- **Claim:** Catalogue — a catalogue's `name` "is always visible; only its
  songs are withheld until unlocked"; "every `Catalogue`'s metadata is
  always sent".
  **Actual:** a locked private catalogue is left out of `catalogues[]`
  entirely (id and name too), deliberately, so the client never learns it
  exists (which is why `catalogue-unlock` carries only a key). A catalogue
  the requesting user owns is also visible before any unlock; the artifact
  doesn't state that rule.
  **Location:** `server/src/song-catalog/visible-catalog.ts` `visibleCatalog` / `isVisible`
  **Severity:** broken-contract

- **Claim:** CatalogSong.lyricLineBreaks — the overlay is a single
  continuous ticker that never uses line boundaries; the field has "no
  visible effect on the rendered UI".
  **Actual:** `mountEngineLyrics` passes
  `groupPlacedIntoLines(placed, song.lyricLineBreaks, passLineBreaksOf(song))`
  to `createLyricsOverlay`; the ticker's whole-line scroll mode
  (`scroll === 'line'`) and the measure markers use those lines.
  **Location:** `client/src/lyrics/engine-lyrics.ts` `mountEngineLyrics`; `client/src/lyrics/lyrics-beat-walk.ts` `groupPlacedIntoLines`; `client/src/lyrics/lyrics-overlay.ts`
  **Severity:** drift

- **Claim:** CatalogueOwnership / CatalogueMembership.grantedVia —
  "creating an ownership grants the matching
  `CatalogueMembership(grantedVia:'owner')`".
  **Actual:** true for `POST /catalogues` and `set-catalogue-owner`, but
  redeeming an invite creates a `CatalogueOwnership` row (co-owner) plus a
  membership with `grantedVia:'invite'`.
  **Location:** `server/src/routes/catalogue-authoring-routes.ts`, invite-redeem handler
  **Severity:** drift

- **Claim:** Catalogue Activation Key, `hash` row — the raw key is "only
  entered once, on the operator's own machine, when running the pipeline's
  `create-catalogue` CLI".
  **Actual:** `POST /catalogues` also accepts `key` in the request body and
  calls `createCatalogue(...)` server side (still never written to disk).
  **Location:** `server/src/routes/catalogue-authoring-routes.ts` `handleCreateCatalogue`; `packages/pipeline/src/create-catalogue.ts` `createCatalogue`
  **Severity:** drift

- **Claim:** Catalogue Activation Key table lists only `salt`, `hash`,
  `epoch` for `catalogue.json`.
  **Actual:** `CatalogueRecord` is `{ name, salt, hash, epoch? }` and
  `parseCatalogueRecord` rejects a record without `name` (the prose under
  the table does mention `name`).
  **Location:** `packages/pipeline/src/create-catalogue.ts` `CatalogueRecord` / `parseCatalogueRecord`
  **Severity:** cosmetic

- **Claim:** Participant.displayName — the "same validation function
  applies to the activation-key input".
  **Actual:** display names use `validateDisplayName` (allows `'` and `&`);
  the key uses `validateActivationKey` = `validateField(…, 256)`, which
  rejects `<>&"'` and control characters.
  **Location:** `server/src/input-validation.ts`
  **Severity:** drift (low)

- **Claim:** Overview / Account Layer — `User`, `CatalogueMembership`,
  `AuthSession`: "These three entities are the *only* persisted records".
  **Actual:** four tables: `app_user`, `auth_session`,
  `catalogue_membership`, `catalogue_ownership` (`0002_catalogue_ownership.sql`);
  `CatalogueOwnership` is documented further down but the counts weren't updated.
  **Location:** `server/src/accounts/migrations/`
  **Severity:** cosmetic

## infrastructure.md

- **Claim:** Session & Real-Time Sync — drift correction "applies
  uniformly to every participant, including the host itself (whose own
  client both reports and receives-and-corrects-against the same value)".
  **Actual:** `correctDrift` returns `null` for the host after the
  stopped-state park branch; the host never drift-corrects while running.
  The artifact's own next paragraph describes the `isHost` guard correctly.
  **Location:** `client/src/playback/playback-sync.ts` `correctDrift`
  **Severity:** drift

- **Claim:** Session & Real-Time Sync — the server refreshes
  `serverTimestamp` alongside each host report and "doesn't recompute or
  extrapolate"; clients project forward from the time since the value was
  authoritative.
  **Actual:** the 1 s tick loop sets `serverTimestamp: Date.now()` for every
  running session without touching `tickPosition`, so a tick up to ~1 s
  old is broadcast as fresh and receivers under-project (can force backward
  corrections at the 35 ms threshold). Likely a code bug rather than a
  stale doc.
  **Location:** `server/src/playback-tick-loop.ts` `startPlaybackTickLoop`; cf. `server/src/handlers/playback-tick-report.ts`
  **Severity:** drift (high confidence on the mismatch, medium on runtime impact)

- **Claim:** Session & Real-Time Sync — tempo lookup is "the same technique
  `lyrics-gap-timing.ts` already uses".
  **Actual:** both `correctDrift` and `lyrics-gap-timing.ts` import the
  shared `localTempoAtTick` / `ticksToMs`.
  **Location:** `client/src/playback/tempo-lookup.ts`
  **Severity:** cosmetic

- **Claim:** Session & Real-Time Sync — `ws-gateway.ts`'s `close` handler
  marks the participant disconnected and broadcasts.
  **Actual:** the `close` handler detaches the socket and calls
  `handleDisconnect`, which does the marking, broadcast, pause-on-empty,
  pending-request clear and pending-start cancel.
  **Location:** `server/src/session/disconnect.ts` `handleDisconnect`
  **Severity:** cosmetic

- **Claim:** Host Transfer — `transferHost(session, toParticipantId)`.
  **Actual:** `transferHost(store: SessionStore, code: string, toParticipantId: string)`.
  **Location:** `server/src/session/host-succession.ts` `transferHost`
  **Severity:** cosmetic

- **Claim:** Host Layout & Early Stop Controls — `earlyStopTick` resets on
  song change, "same lifecycle as `lobbyCursorTick`"; also points to
  `lobbyCursorTick`/`spotlightMode` being described in "Session & Real-Time
  Sync, above", where they are not.
  **Actual:** `song-select` resets `earlyStopTick` but never touches
  `lobbyCursorTick`, which is nulled only by `runStartFlow`.
  **Location:** `server/src/handlers/song-select.ts`; `server/src/session/playback-flow.ts` `runStartFlow`
  **Severity:** cosmetic

- **Claim:** Input Validation — display name and activation key go through
  "one shared function"; input is "rejected or stripped"; "both values are
  currently unbounded".
  **Actual:** separate `validateDisplayName` (max 64) and
  `validateField(…, 256)`; input is only rejected, never stripped; both are
  bounded. (Later paragraphs of the section are correct.)
  **Location:** `server/src/input-validation.ts`
  **Severity:** cosmetic

- **Claim:** Song Catalog Delivery — `catalog-static.ts` "needs two changes
  for recordings" (`audio/mpeg`, HTTP Range), "presently pipes a plain 200
  with no range handling"; "the first HTTP surface this server exposes".
  **Actual:** both are built: `.mp3 → audio/mpeg`, `parseRange` with 206 /
  `Content-Range`, 416, `Accept-Ranges`. The server also has auth,
  authoring, upload and client-static routes.
  **Location:** `server/src/routes/catalog-static.ts` `createCatalogRequestHandler`
  **Severity:** drift

- **Claim:** Catalogue Activation Key Unlock —
  `crypto.scrypt(key, storedSalt, storedHash.length)`; only a hash that
  decodes to no bytes never matches.
  **Actual:** key length is the constant `CATALOGUE_KEY_HASH_BYTES` (64);
  any stored hash whose decoded length isn't 64 is rejected before hashing
  (hashing to the stored length was rejected because a short hash is
  guessable). Following the doc would reintroduce that weakness.
  **Location:** `server/src/handlers/catalogue-unlock.ts` `verifyKey`; `packages/shared/src/catalog.ts`
  **Severity:** drift

- **Claim:** Tab Rendering — `applyThemeColors()` picks from
  `darkTabColors` / `lightTabColors`.
  **Actual:** maps six themes: `dark`, `light`, `cyberpunk-dark`,
  `cyberpunk-light`, `mono-dark`, `mono-light`.
  **Location:** `client/src/tab/tab-renderer.ts` `applyThemeColors`; `client/src/tab/brand-colors.ts`
  **Severity:** drift

- **Claim:** Horizontal view — render scale fits the staff "between 60% of
  the start scale and the start scale".
  **Actual:** bounds are 0.6× to 3× the start scale.
  **Location:** `client/src/tab/horizontal-fit.ts` `MIN_SCALE_FACTOR`, `MAX_SCALE_FACTOR`, `fitHorizontalView`
  **Severity:** drift

- **Claim:** Continuous Integration — env parity is deliberately not run in
  CI because it would pass vacuously ("theater").
  **Actual:** CI has an "Env parity" step running `pnpm check:env:source`
  (`checkAgainstSource`), which compares each `.env.example` against the
  keys the code reads, never passes vacuously, and checks `config.ts` is
  the only server file reading `process.env`.
  **Location:** `.github/workflows/ci.yml` step "Env parity"; `scripts/check-env-parity.mjs` `checkAgainstSource`
  **Severity:** drift

- **Claim:** Continuous Integration — CI runs typecheck plus server, client,
  client CT and pipeline vitest.
  **Actual:** one job (`ci`) also runs `pnpm build` first, `pnpm
  test:scripts`, the shared package's tests and client e2e.
  **Location:** `.github/workflows/ci.yml`
  **Severity:** drift

- **Claim:** In-App Authoring, per-user visibility —
  `visibleCatalog(catalog, session, userId)` gains a `userId` parameter and
  checks `CatalogueOwnership` via the `ownerId` index.
  **Actual:** `visibleCatalog(catalog, session, ownedCatalogueIds: readonly string[] = [])`
  stays a pure filter; callers resolve ownership with
  `accountStore.getOwnershipsByOwner(userId)` first.
  **Location:** `server/src/song-catalog/visible-catalog.ts` `visibleCatalog`
  **Severity:** drift

- **Claim:** Deployment / Production Annotations — a project-level
  `terraform destroy` "won't remove [the hand-made Postgres] and could
  orphan it".
  **Actual:** `railway_project.app` has `lifecycle { prevent_destroy = true }`,
  so such a destroy fails loudly; the guard isn't mentioned.
  **Location:** `infra/main.tf` `resource "railway_project" "app"`
  **Severity:** drift

- **Claim:** Deployment / Production Annotations — secrets include "the
  `AuthSession`-signing/id secret".
  **Actual:** `sts_session` carries an unsigned opaque id;
  `SESSION_COOKIE_SECRET` signs only `sts_auth_tx` and invite tokens (the
  artifact's own F003 paragraph says this correctly). `server/.env.example`'s
  comment repeats the wrong claim.
  **Location:** `server/src/auth/cookies.ts` `SESSION_COOKIE`; `server/src/routes/catalogue-authoring-routes.ts` `signValue`
  **Severity:** drift (low)

- **Claim:** Deployment — `connect()` "currently always builds
  `ws://${location.hostname}:${backendPort}`, defaulting `backendPort` to
  '6080'".
  **Actual:** same-origin mode is built: with `VITE_BACKEND_PORT` set it
  uses `ws://host:port`, unset it uses `wss`/`ws` to `location.host`; no
  6080 default in the client.
  **Location:** `client/src/session/ws-client.ts`, WebSocket URL builder
  **Severity:** cosmetic

- **Claim:** several stale paths and names in Tab Rendering, Lyrics, Auth
  and CI sections.
  **Actual:** `playwright.config.ts` is `client/playwright.config.ts`;
  `enablePlayer`/`soundFont` are set in `createTabSettings`, not
  `createTabRenderer`, and recording mode sets no `soundFont` but
  `playerMode = EnabledBackingTrack`; `catalog-static.ts` is
  `server/src/routes/catalog-static.ts`; the raw-line beat projection also
  carries `isGrace` and `isShiftSlideOrigin`
  (`packages/shared/src/lyrics-raw-line.ts`); with no DB the auth routes
  answer 404, not "unavailable" (`server/src/auth/auth-routes.ts`).
  **Location:** as listed
  **Severity:** cosmetic

## ui.md

- **Claim:** Lobby View — the Song & part picker auto-opens "whenever the
  current participant has no song selected … or no part selected"; once
  dismissed it stays closed.
  **Actual:** picking a part also runs `closeSongPartModal`, which sets
  `songPartDismissed = true`, and nothing ever resets it. After a host song
  change resets parts, the picker doesn't reopen for anyone who had picked;
  after Leave/Removed (App isn't remounted) the next session in the same
  page load never auto-opens it.
  **Location:** `client/src/App.svelte` `songPartDismissed`, `closeSongPartModal`, auto-open `$effect`; `client/src/components/SongPartModal.svelte` `selectPart`
  **Severity:** drift

- **Claim:** Lobby View inventory table — `Song & part | Bar (Lobby)`.
  **Actual:** rendered in the Bar in both Lobby and Playback (fixed in
  `71286c2`, dba8 F001); only the auto-open is Lobby-only.
  **Location:** `client/src/App.svelte` `controls()` snippet; `client/src/ui/overlay-rules.ts` `songPartAutoOpens`
  **Severity:** cosmetic

- **Claim:** In-App Authoring, ownership/invites — visiting an invite link
  while signed in grants membership and ownership in one action.
  **Actual:** `createInvite` returns `${origin}/?invite=<token>`, but
  nothing in `client/src` reads `?invite=` or calls `POST /invites/redeem`;
  the live "Generate invite link" control hands out a URL that just lands
  on Landing.
  **Location:** `client/src/catalog/authoring-api.ts` `createInvite`; `client/src/components/AuthoringModal.svelte`; server side `server/src/routes/catalogue-authoring-routes.ts`
  **Severity:** broken-contract

- **Claim:** Account & Sign-In, States — "Accounts unavailable" is reserved
  for `accountsEnabled: false`; a transient `/me` failure leaves the
  resolved account state untouched.
  **Actual:** `loadAccount` maps any failure (network or non-200) to
  `status: 'unavailable'`; it runs at boot and again after creating a
  catalogue, so a blip there hides a signed-in owner's account menu. Only
  `signOut` follows the rule.
  **Location:** `client/src/account/account.ts` `loadAccount`; `client/src/App.svelte` `onCatalogueCreated`
  **Severity:** drift

- **Claim:** Landing, remembered display name — the field stays a normal
  editable input; the pre-fill applies only to an otherwise-empty field;
  otherwise "the existing localStorage persistence takes over".
  **Actual:** Landing re-runs its `$:` refill whenever `displayName`
  becomes empty, so a signed-in user can't clear it to get the
  server-assigned "Bill". Landing never pre-fills from a locally persisted
  name (it's stored only inside the rejoin record, cleared on Leave).
  **Location:** `client/src/views/Landing.svelte`; `client/src/session/session-persistence.ts`
  **Severity:** drift

- **Claim:** Landing, input hardening — no client-side handling beyond a
  practical length cap matching the server's.
  **Actual:** no `maxlength`; instead `displayNameError` / `joinCodeError` /
  `activationKeyError` show inline errors on blur (length, refused
  characters, join-code format) and disable submit. Errors compute only on
  blur, so an over-long name submitted with Enter still reaches the server.
  **Location:** `client/src/ui/input-validation.ts`; `client/src/components/TextInput.svelte`
  **Severity:** drift (low)

- **Claim:** Lobby status line, step 1 — "Connecting…".
  **Actual:** `lobbyStatus` returns it only with no session, but the Bar
  renders only under `showBar && session`, so it never shows.
  **Location:** `client/src/session/lobby-status.ts`; `client/src/App.svelte`
  **Severity:** cosmetic

- **Claim:** Settings › Playback › Early stop point — "tab content past
  that point renders visually de-emphasized".
  **Actual:** `.early-stop-dimmed` is a fixed bottom-third gradient, not
  tied to the stop bar, and only in the paged view (code comment calls it a
  known limitation).
  **Location:** `client/src/App.svelte` `.early-stop-dimmed`
  **Severity:** drift

- **Claim:** stale wording across Account, Modal, Iconography, People and
  About sections.
  **Actual:** account-menu States bullets still say "Landing and the Bar"
  (it's Landing and the Menu footer, `components/Menu.svelte`
  `.menu-footer`); the modal rationale calls Sign out and Leave Bar
  controls (both are in the Menu); the icon package is `@lucide/svelte`,
  not `lucide-svelte`; the People "HOST · Lead Guitar" example is now a
  Crown icon plus visually hidden "Host" (`components/ListRow.svelte`), and
  the participant sublabel uses the flat `formatPartDisplayName` string,
  so the part detail isn't de-emphasized there; About links
  https://www.alphatab.net/ ("alphaTab"), not `@coderline/alphatab`
  (`components/HelpAboutSections.svelte`).
  **Location:** as listed
  **Severity:** cosmetic

- **Claim:** View tab — host-only sections show a badge and readout to
  everyone, "never nothing" (general rule), vs "host only" for "Everyone
  follows me".
  **Actual:** the section is hidden from non-hosts; they see only the
  "You're following…" hint while it's on. The artifact contradicts itself;
  the code matches the narrower statement.
  **Location:** `client/src/components/settings/ViewTab.svelte`
  **Severity:** cosmetic (low confidence)

- **Claim:** Playback View, Lyrics part — before playback starts (or before
  any line's timestamp has passed), "the first line is highlighted as the
  upcoming one".
  **Actual:** no line is active on load; `activeLineIndex` stays -1 until a
  real `playerPositionChanged` with `api.isReadyForPlayback` (pre-highlight
  deliberately removed, T003 / feedback F005).
  **Location:** `client/src/lyrics/full-lyrics-sheet.ts` `createFullLyricsSheet`, fetch `.then` and `onPosition`
  **Severity:** drift

- **Claim:** Playback View, gap timing indicator — a gap-indicator line of
  four dots is inserted between the two real lines, each lighting up in
  turn.
  **Actual:** the four `.gap-dot` spans sit at the front of the upcoming
  line's own `.lyric-line` ("···· Hello there", T002 / feedback F006); only
  the drain bar is a separate element. Only the current dot carries
  `.active`.
  **Location:** `client/src/lyrics/full-lyrics-sheet.ts` `renderGapIndicators`, `updateGapIndicators`
  **Severity:** drift (medium confidence on the "in turn" reading)

- **Claim:** States › Session toasts — the "Host picked …" toast is Lobby
  status, "in the Lobby only".
  **Actual:** the `songChanged` branch toasts non-hosts in any view; only
  readiness toasts check `ctx.view === 'lobby'`.
  **Location:** `client/src/session/session-toasts.ts` `createSessionToaster` › `update`
  **Severity:** drift (low, medium confidence)

- **Claim:** Playback View, recording mode — the audio source control
  "lives with the other host playback controls".
  **Actual:** it's in Settings › Audio, not Settings › Playback (ui.md's own
  inventory table says Settings › Audio).
  **Location:** `client/src/components/settings/AudioTab.svelte`
  **Severity:** cosmetic

## pipeline.md

- **Claim:** Pipeline Stages §1 — `.lrc` example `[00:12.340]I'm a creep`
  (three fractional digits).
  **Actual:** `formatTimestamp` uses `seconds.toFixed(2)` → `[00:12.34]`;
  the client parser accepts both, so nothing breaks.
  **Location:** `packages/pipeline/src/lrc-writer.ts` `formatTimestamp`
  **Severity:** cosmetic

- **Claim:** §1 Repeats — "The line *text* is still the raw GP line";
  only line-boundary counts come from lrclib.
  **Actual:** when GP has no line breaks and lrclib returns synced lyrics,
  `lines = timedLines.map((l) => l.text)`; the lrclib text is what
  `buildLrc` writes.
  **Location:** `packages/pipeline/src/extract-lyrics.ts` `extractLyrics`
  **Severity:** drift

- **Claim:** §1 / Repeats — each lrclib timestamp is matched to the closest
  syllable tick on the playback timeline.
  **Actual:** `alignLinesByTimestamp` converts lrclib ms to playback ticks
  (`buildMsToTick`) but compares them with written-tick syllables before
  any unroll, so boundaries after the first repeat would shift for songs
  with repeats and no GP line breaks.
  **Location:** `packages/pipeline/src/line-breaks.ts` `alignLinesByTimestamp`
  **Severity:** drift (medium confidence, read from code, not reproduced)

## brand.md

- **Claim:** Tab Notation & Playback Cursor tables — cursor neon-pink
  near-opaque (dark), `#a3134f` deep rose (riot-light); base lyric text
  `#8a6a00` (riot-light) / `#00647d` (cyberpunk-light).
  **Actual:** `.at-cursor-bar` is `var(--live-dim)` (0.35 alpha);
  `.at-cursor-beat` is `var(--live)` at `--cursor-beat-opacity: 0.6`; the
  riot cursor is `#ff0033` in both modes (no `#a3134f` anywhere);
  `--lyric-base` is `var(--hazard)` (`#c77700` riot-light, `#0090b8`
  cyberpunk-light).
  **Location:** `client/src/styles/alphatab.css`; `client/src/styles/tokens.css`; `client/src/lyrics/lyrics.css`
  **Severity:** drift

- **Claim:** riot/cyberpunk tables — "Lobby pre-playback pointer …
  deliberately *not* pink", drawn by a "lobby cursor overlay".
  **Actual:** no lobby overlay; `lobbyCursorTick` is applied as
  `api.tickPosition`, so it's alphaTab's `.at-cursor-beat` in `--live`, same
  as the playback cursor (only the Mono table says so).
  **Location:** `client/src/session/session-sync-binding.ts`; `client/src/playback/playback-sync.ts`
  **Severity:** drift

- **Claim:** UI Chrome Redesign — a new theme is "a new pair of
  `[data-theme]` blocks plus a new toolbar entry in `.storybook/preview.ts`
  … nothing else changes".
  **Actual:** also needs `THEMES` in `client/src/preferences/theme.ts`,
  `THEME_FAMILIES` + label in `client/src/components/settings/ViewTab.svelte`,
  a palette in `client/src/tab/brand-colors.ts` and the theme map in
  `client/src/tab/tab-renderer.ts`, and selectors in `client/src/styles/motifs.css`.
  **Location:** as listed
  **Severity:** drift

- **Claim:** Cyberpunk fill bullet — HazardBar "picks the class from
  `data-theme`".
  **Actual:** HazardBar always carries `hazard-stripes led-marquee
  plain-fill`; CSS selectors choose. Bar.svelte does the same for edges.
  **Location:** `client/src/components/HazardBar.svelte`
  **Severity:** cosmetic

- **Claim:** Voice & Tone — "no exclamation points".
  **Actual:** "Copied!" confirmation.
  **Location:** `client/src/components/JoinCodeChip.svelte`
  **Severity:** cosmetic (medium confidence that the rule covers transient confirmations)

## constitution.md

- **Claim:** Principle VI (single source of truth for shapes).
  **Actual:** the `meta.json` shape is typed twice: pipeline `CatalogMeta`
  and the server's private `interface SongMeta` (the server already imports
  `CatalogueRecord` from the pipeline, the intended pattern).
  **Location:** `packages/pipeline/src/catalog.ts` `CatalogMeta`; `server/src/song-catalog/catalog-loader.ts` `SongMeta`
  **Severity:** drift

- **Claim:** Principle VI.
  **Actual:** the consent record shape isn't shared: the server defines
  `ConsentRecord`; the pipeline's `recordConsent` writes an untyped inline
  `{submitterName, tosVersion, acceptedAt}`.
  **Location:** `server/src/song-catalog/consent.ts` `ConsentRecord`; `packages/pipeline/src/record-consent.ts` `recordConsent`
  **Severity:** drift

- **Claim:** Principle VI (shared logic).
  **Actual:** `[mm:ss.xx]` LRC timestamp parsing exists twice:
  `parseLrclibLinesWithTimestamps` and the client's `parseLrc`. Minor: the
  server's slug error text hard-codes "(at most 64)" instead of
  `SLUG_MAX_LENGTH`.
  **Location:** `packages/pipeline/src/lrclib.ts`; `client/src/lyrics/lrc-parser.ts`; `server/src/routes/catalogue-authoring-routes.ts`
  **Severity:** drift (medium confidence: one parses lrclib output, the other our own `.lrc`)

- **Claim:** Quality Standards — every source language is typechecked in
  `check`, or the README names the exclusion.
  **Actual:** `client/tsconfig.json` includes only `src`, so
  `client/e2e/*.spec.ts`, `client/playwright.config.ts`,
  `client/vite.config.ts` and `client/.storybook/*.ts` are never
  typechecked; the README names only `tools/` as excluded.
  **Location:** `client/tsconfig.json` `include`
  **Severity:** drift

- **Claim:** Principle X (Whoever Subscribes Disposes).
  **Actual:** `startSessionPersistence` drops the `clientStore.subscribe(...)`
  disposer and returns nothing (cf. `startDocumentTheme`, which returns its
  disposer).
  **Location:** `client/src/session/session-persistence.ts` `startSessionPersistence`
  **Severity:** drift

## Unconfirmed (not counted)

Low-confidence observations, worth a look but not recorded as defects:

- infrastructure.md Start Negotiation says "every connected participant is
  `ready`"; the code leaves the host out of the count and flips a `loaded`
  host to `ready` (`server/src/handlers/playback-control.ts`).
- infrastructure.md says the post-unlock `catalog` message carries "that
  catalogue's" songs; it carries the full `visibleCatalog`.
- infrastructure.md Host Succession calls the no-DB re-derive "a no-op";
  with `DEV_UNLOCK_ALL_CATALOGUES` it resets dev pre-unlocks on host change.
- ui.md says pressing Solo again un-solos; `AudioTab.svelte` `soloTrack`
  appears to re-apply solo.
- datamodel.md `pendingHostRequest`: `host-delegate` to someone other than
  the requester leaves the request pending; "any host transfer that
  resolves it" is ambiguous.

The lyrics ticker (bar numbers, stop/seek reset, wordless bars) showed no
drift, but its runtime behavior was not exercised because a fix is in
flight there.

## Documented but never built (route to `/ardd-backlog --from-artifacts`)

Not defects: logout-everywhere (infrastructure.md); the "remembered"
affirmation when a signed-in host enters an activation key, the
per-catalogue song list in My catalogues, and an upload "done" state
(ui.md). Items the artifacts already mark deferred or out of scope
(`serverTimestamp` latency compensation, emitted-position reporting,
in-app sync-point authoring, the upstream alphaTab glyph-color request)
are left out.
