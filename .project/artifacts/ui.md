---
name: ui
status: stable
last_updated: 2026-12-02
diagram_type: graph TD
render_section: UI
diagram_status: stale
---

# UI

## Overview

Three-view flow: landing (create/join) → lobby (pick song/part, see who's
ready) → playback (synchronized scroll/lyrics/metronome view). View state
lives in the single client store (constitution principle I); components
don't hold their own nullable refs set as a side effect of framework
lifecycle hooks.

Client reactivity/templating is Svelte + Vite (plain Svelte, not
SvelteKit — see infrastructure.md).

An **optional account layer** (Account & Sign-In, below) sits alongside this
flow without changing it: every view works fully signed-out — the default — and
signing in never gates anything. It only *adds* (a signed-in host's redeemed
catalogue unlocks are remembered; in-app authoring later). When the server runs
with no database configured (infrastructure.md's DB-optional boot), the sign-in
affordances are simply absent and the app presents exactly as it does today.

## Landing View

An initial chooser ("Create a session" / "Join a session") leads to one of
two separate forms, each with its own "Your name" input: the create form
just needs a name; the join form additionally needs a session code. Each
form is a native `<form>` with its own `onsubmit`, so pressing Enter
submits that form directly — no shared name field and no keydown-guessing
between two co-located actions, since only one form is ever shown at a
time. Both forms have a small "Back" control returning to the chooser.
The name is optional (`default-display-name`): the input is labeled
"Your name (optional)" with "Bill" as its placeholder, and Create
session / Join don't wait for it (Join still needs the session code).
Someone who leaves it blank is named by the server: the first unnamed
person in a session is "Bill", the next "Bill II", then "Bill III" and so
on in Roman numerals, skipping any of those names already taken in the
session (including one somebody typed) and reusing the lowest free one.
No two people in a session share a name (`unique-display-names`): a typed
name someone already has gets a Roman numeral too, so "Ann" becomes
"Ann II", and a name that already ends in a numeral counts up ("Ann II"
becomes "Ann III", skipping any taken). Names are compared ignoring case
and surrounding spaces. A returning participant keeps their own name.
Persists session code + display name (e.g. to localStorage) so a refresh
can silently rejoin, bypassing the chooser entirely when a stored session
exists.

**Remembered display name (`remember-logged-in-display-nam`).** When a
signed-in `User` (Account & Sign-In, below) has no locally-persisted
display name for this browser yet (a first visit, or after clearing
storage), both the create and join forms' "Your name" input pre-fills
from the account's provider-profile `displayName` (datamodel.md) instead
of starting blank — but the field stays a normal editable text input, not
read-only: the user can still retype it before submitting, and whatever
they submit is what's sent (Session Creation/Join messages,
infrastructure.md), same as today. Once a name has been typed and a
session created/joined, the existing localStorage persistence (above)
takes over as usual — the account-derived pre-fill only ever applies to
an otherwise-empty field, never overwrites a value the user already
typed or a previously-persisted local name. Signed-out users see the
same blank-by-default field as today.

**Input hardening (feedback-input-sanitization-hardening-7a9a F001).**
The name typed here (and the activation-key input, Lobby View below) is
free text sent to the server as-is; validation/sanitization is enforced
server-side (infrastructure.md, datamodel.md), not by this form — the
client applies no special client-side stripping beyond a practical
length cap reflecting the server-enforced one, so a user sees their
input rejected/truncated consistently rather than accepted here and
rejected later.

## Account & Sign-In (Optional)

Optional identity layer (constitution v1.5.0; infrastructure.md's User
Accounts). **Strictly additive and never a gate**: create, join, pick, and play
all work fully signed-out — the default — and no view is ever blocked behind
sign-in.

**Sign-in affordance.** The same small **account menu** (the `AccountMenu`
component) renders in both the **Landing View** chooser and, inside a session,
the foot of the Menu's section list (menu-consolidation moved it off the Bar,
which keeps only Song & part · Menu · Mute sound · transport · Ready; guess, 2026-11-28 —
the signed-in name and text actions don't fit a 360px Bar), so a signed-in user
can see who they are and sign out from anywhere — before joining a session and
inside one. It shows the signed-in
display name (from the provider profile) with a **Sign out** action when
signed-in, and a compact "Sign in" link when signed-out; on Landing it stays
visually subordinate to Create/Join (it's optional, never a gate). When
accounts are unavailable it renders nothing (see States). Choosing a provider
hands off to the provider's OAuth consent screen
(infrastructure.md's OAuth flow) as a full-page redirect; on return the app
reloads and silently rejoins any stored session via the Landing View's existing
refresh-rejoin path — so there is no special mid-session login handling.

**What signing in changes — nothing is removed, only added:**
- In the Lobby song picker, a private catalogue the **signed-in host is already
  a member of appears pre-unlocked** — its group and songs list directly,
  without the host entering its activation key, because it auto-unlocked from
  the host's membership (infrastructure.md). The host never re-types a key
  they've redeemed before — the motivating payoff of the feature.
- Entering an activation key **while signed in** persists the unlock to the
  host's account for future sessions (a subtle "remembered" affirmation),
  versus the signed-out case where it unlocks only the current session.
- **In-app authoring (Phase 2)** — see the dedicated section below.

**States** (the account menu behaves identically wherever it renders — Landing
and Bar):
- *Signed-out* (default) — full functionality; the account menu is a "Sign in"
  link (on both Landing and the Bar). Indistinguishable from today's app for
  anyone who never signs in.
- *Signed-in* — account menu shows display name + Sign out (on both Landing and
  the Bar); member catalogues appear pre-unlocked in the picker.
- *Signing out* — **Sign out** revokes the session server-side, then confirms
  the outcome by **re-reading `/me`** (the source of truth) rather than trusting
  the `/auth/logout` response — which can be aborted client-side even when the
  server completed the logout. On a `/me` that reports *Signed-out*, the account
  menu flips to *Signed-out* **in memory**, with no page reload. A **failed**
  sign-out (still *Signed-in* per `/me`) keeps the user *Signed-in* and surfaces
  a terse **Error toast** ("Sign out failed — please try again."), rather than
  reloading into a signed-out-looking state — same terse-toast Error pattern as
  other per-action failures (States, below). Re-reading `/me` instead of trusting
  the logout response fixes the race where a trailing `window.location.reload()`
  aborted the in-flight logout and left the user still signed in (feedback F001).
  If the post-logout `/me` confirmation is itself **unreachable/aborted** (a
  transient network failure, not a server answer), the account menu stays
  *Signed-in* and surfaces the same retryable **Error toast** — it does **not**
  fall through to *Accounts unavailable* (that state means "the server has no
  accounts", a claim only an actual `/me` answer can make; a failed fetch never
  touches the account store). The user simply retries (feedback F003).
- *Accounts unavailable* — when the server runs with no database configured
  (infrastructure.md), the account menu renders nothing anywhere; the sign-in
  affordances are simply **absent** (on both Landing and the Bar), not shown
  disabled or errored; the app presents exactly as the signed-out case. This is
  reserved for a server that reports accounts are off (`/me` with
  `accountsEnabled: false`) — never a transient `/me` fetch failure, which
  leaves whatever account state was already resolved untouched.

## In-App Authoring (Phase 2 — Optional, Owner-Only)

Reachable only for a signed-in `User` who owns at least one catalogue
(`CatalogueOwnership`, datamodel.md) — absent entirely for a signed-out or
non-owner participant, same "absent, not disabled" pattern the account menu
itself uses. A new "My catalogues" entry in the account menu (Landing and
the Menu, alongside Sign out) opens the authoring surface as its own modal, not a
tab inside the Song & Part modal or the Menu — authoring is a
distinct activity from picking a song to play, not a mode of either.

- **Catalogue list** — every catalogue the signed-in user owns, with a
  "Create catalogue" action (name + public/private + key, mirroring the
  CLI's `create-catalogue` arguments) and, per catalogue, an "Add song"
  action and a song list. The slug field's inline feedback (on blur) uses
  the same shared rule the server and CLI apply (`isValidCatalogueSlug`):
  lowercase letters, digits and hyphens, at most `SLUG_MAX_LENGTH`
  characters, and `default` is reserved — so the form flags exactly the
  slugs the server would refuse, with a message saying which rule applies.
- **Add song** — a file picker for a `.gp` file plus the same consent
  fields the CLI's `record-consent` step captures (submitter identifier,
  ToS acceptance) — one form, not two separate steps, since both are
  required before a song can be added. Submitting shows real progress
  (uploading → pipeline running → done/error) rather than a single opaque
  spinner, since server-side pipeline extraction (infrastructure.md) can
  take a few seconds and a bare spinner gives no signal if it's stuck vs.
  slow. An error (parse failure, oversized file, pipeline extraction
  failure) surfaces inline in the form, not as a toast — the user needs to
  see it next to the file they picked to retry meaningfully, unlike the
  terse toast pattern used for session-level errors elsewhere (States,
  below) which have no comparable "try again with this specific input"
  context.
- **Recordings (2026-11-30)** — per catalogue, next to "Add song" and
  "Co-owners", a "Recordings" panel listing each song ("Artist – Name")
  with "No recording", "Recording", or "Recording · Needs sync points", and
  an Upload (or Replace) control taking an `.mp3`. The upload shows its
  percentage, then "Uploaded." or, for a song without sync points,
  "Uploaded. It plays once sync points are added.", and the list refreshes.
  A refusal (not an MP3, variable bitrate with the command to fix it, too
  large) shows under that song in the server's words, not as a toast. The
  action is absent when the server has recording upload off
  (`recordingUploadEnabled` on `/me`).
- **Consent/ToS capture** — the in-app equivalent of the CLI's
  `record-consent`, writing the same Consent Record shape
  (infrastructure.md). On the public Railway deployment, if the runtime
  consent-gating flag (infrastructure.md) is off (no real ToS text yet),
  the "Add song" action itself is **absent** — same pattern as every other
  server-capability gate in this app (Accounts unavailable, above) — not
  shown disabled with an explanatory tooltip. Self-hosted deployments with
  the flag unset entirely (no gate configured) see the action normally.
- **Ownership/invites** — a "Co-owners" section per catalogue listing
  current owners and an invite-by-link control (the design's recommended
  transport — no email-sending infrastructure exists or should exist for
  this). Generating an invite link is owner-only; visiting one, for a
  signed-in user, grants `CatalogueMembership(grantedVia:'invite')` and
  `CatalogueOwnership` in one action — there is no separate "accept"
  step distinct from following the link while signed in, mirroring the
  existing pattern of host actions in this app being immediate and terse
  (Lobby View's "Make host" control, below, is the precedent).
- **Member invites (2026-11-30)** — an access-only link for people who
  should hear the private songs but not edit them (the band). It names one
  or more private catalogues and lasts 30 days by default; the operator
  makes it with the `create-member-invite` CLI (infrastructure.md). Opening
  `/?invite=<token>` takes the token off the address and remembers it on
  the device. Signed out, Landing shows "You've been invited to the band's
  private songs. Sign in to unlock them; you won't need a code." with
  Google and GitHub sign-in buttons. Once signed in (on that load, or after
  the sign-in round trip), it is redeemed with no further step and a toast
  names what was unlocked ("Invite accepted: Kinda Bad I and Kinda Bad II
  are unlocked for you."); an expired or refused link is dropped with a
  toast saying to ask for a new one. Each catalogue then unlocks whenever
  that person hosts, like a typed key.
- **Unpublished catalogue visibility** — an owner sees their own
  not-yet-shared-with-anyone catalogue in the Lobby's song picker the
  moment they join a session, even though no one has unlocked it by key —
  the per-user visibility infrastructure.md's `visibleCatalog()` extension
  provides. It renders identically to any other visible private
  catalogue in the picker; there is no separate "draft" visual treatment,
  since an owner-visible catalogue is fully playable, not a preview.

## Lobby View

The persistent Bar's identity area always shows the session's join code
(`Session.code`), regardless of whether a song has been selected yet —
once a song is picked, its name/artist render alongside the join code,
not in place of it, so participants can still read off the code to invite
others after song selection. Below 640px the "Join code:" label is hidden
(it stays in the accessible name, "Copy join code ABCD"), and the song
wraps under the code inside the identity area rather than squeezing it.

**Lobby status line** (feedback-lobby-info-placement-8e47 F001/F002,
menu-consolidation; `client/src/session/lobby-status.ts`). In the Lobby, a short
status sits beside the join code, always visible: it's part of the Bar,
so a top lyrics strip can't hide it (F001) and it never scrolls away.
There is no "Lobby" heading and no hint above the tab any more: the Lobby
view body is empty, and the tab (once a part is picked) starts right
under the position strip. Checked in this order:

1. No session loaded yet: "Connecting…"
2. No song selected: "Pick a song" for the host, "Waiting for a song" for
   everyone else.
3. This participant has no part: "Pick your part".
4. Otherwise the readiness count, "2/3 ready", or "All ready" once
   everyone is. Only connected participants count
   (feedback-prod-walkthrough-2026-11-28-4c03 F004): someone who has
   dropped off keeps their seat but isn't counted until they're back, so
   "All ready" doesn't wait on them. The Bar's readiness fill and the
   readiness toasts count the same way (`lobby-status.ts` `readyCount`).

It truncates with an ellipsis (full text in its `title`) before the join
code would. Not a live region: changes are announced by the session
toasts (States, below), so a screen reader doesn't hear them twice.
Hidden in Playback.

**Click-to-copy join code (feedback-join-code-click-to-copy-4971 F001).**
The join-code chip is itself a clickable control (not just selectable
text): clicking it copies `Session.code` to the clipboard
(`navigator.clipboard.writeText`) and shows a brief inline confirmation
(e.g. the chip's label swaps to "Copied!" for a moment, reverting on its
own — no toast, since this is a transient success not an error). Same
icon-only-control accessible-name rule applies if rendered with a copy
icon (Bar controls, below) — the accessible name states the action
("Copy join code") not just the code's value. Falls back to no-op (chip
still displays the code, still selectable/copyable by hand) if the
Clipboard API is unavailable (e.g. non-secure context) — never an error
state for something this low-stakes.

Song and part selection happens in a modal, not inline in the Lobby body
— opened via a "Song & part" control in the persistent nav bar, and
opened **automatically** whenever the current participant has no song
selected for the session or no part selected for themselves. The modal is
always **dismissible** (× / backdrop click / Escape); once dismissed it
stays closed until reopened via the "Song & part" nav control, even while
song or part is still unset — but only for the current song in the current
session. It opens by itself again after the host changes the song (or
picks the first one, if it was dismissed before any song was chosen), and
after Leave or being removed and then joining a session again, the same
one included. Rationale: a persistent Bar control (Sign out,
Leave) must stay reachable, so no modal may permanently trap the user —
dismissing the picker always reveals the Bar beneath it. Inside it: host
picks a song from the catalog (name + artist per entry, delivered once
per client on session create/join — infrastructure.md, datamodel.md) via
a simple list picker, grouped by `Catalogue` (`catalog-activation-key-access`)
when more than one **visible** catalogue is present — a public catalogue's
songs list directly under its name. A private, not-yet-unlocked catalogue
**does not appear in the picker at all** — no name, no locked indicator, no
song list; the client never even learns it exists, because the server's
`visibleCatalog` withholds locked catalogue metadata entirely
(infrastructure.md). The host (and only the host) instead sees a **single
standalone "Enter activation key" control** in the modal body — persistent, not
attached to any catalogue group, since the host no longer picks *which* locked
catalogue to unlock (there is nothing shown to pick). Submitting a key sends
`catalogue-unlock { key }` (infrastructure.md — no catalogue id); the server
resolves the key against every locked catalogue and, on a match, the
newly-unlocked catalogue's group appears in the list, exactly as an
already-unlocked private catalogue would; on a wrong key (or a key matching no
catalogue — indistinguishable by design), a toast (States, below), same terse
pattern as other errors here. When the host is **signed in and already a
member** of a private catalogue, that catalogue is **pre-unlocked** here — its
group appears from the start, without the host entering any key (Account &
Sign-In, above); and entering a key while signed in **persists** the unlock to
the host's account for future sessions, not just this one (infrastructure.md).
Signed-out, the key control and its per-session-only unlock behave exactly as
before. A non-host participant never sees the locked catalogues nor the unlock
control — waiting on the host, same as every other host-gated action in
this modal. Selecting an entry broadcasts the choice to every
participant in the session so the part picker reflects the newly-selected
song's `Session.availableParts`. Re-selecting a different song while
participants already have parts chosen resets those choices (a part
index/id from the old song's `CatalogSong.parts` has no guaranteed
meaning against the new song) — each participant's `selectedPart`
reverts to `null` and readiness to `'no-part'`, same as first joining.
Each participant picks their part and signals readiness.

**Picker rows** (feedback song-catalog-picker-unwieldy-7c3e F004;
`client/src/components/PickerRow.svelte`): there is no per-row "Select"
button. For the host, each song row is itself one button spanning the
whole row, named after the song with the artist as its description, with
a hover/pressed state and a visible focus ring. For a non-host, song rows
are plain, non-interactive text. While browsing ("Change song"), the
current song's row is highlighted and marked `aria-current`; it stays
tappable, since re-picking it is a server no-op that returns to the
summary. The "Your part" list works the same way for everyone: tapping a
part row picks it. The part you have selected is shown by highlighting
the whole row (plus a check mark, so color isn't the only cue), is marked
`aria-current`, and is not a button, so it can't be tapped again (user,
2026-11-27: "highlight the whole row and make it not clickable"). This
includes the Lyrics row; when the song has no `.lrc`, it is a disabled
button.

**Parts the band doesn't play** (`CatalogPart.unused`, owner request
2026-11-30): the "Your part" list shows the parts the band plays, then
Lyrics. Unused parts follow in a collapsed section, "Not played by the
band (n)" (a native `<details>`, dimmed rows, same chevron toggle as a
catalogue heading), which starts open only when your own selected part is
one of them. A song with no unused part shows no such section.

**Catalog list layout** (feedback song-catalog-picker-unwieldy-7c3e
F001–F003):
- **Even spacing (F001).** The search box, each catalogue section and the
  host's activation-key control sit in one column with one fixed gap, so
  every catalogue heading (and the lone "Catalog" heading) has the same
  space above it and the same, smaller space below it, whatever comes
  before it.
- **Collapsible sections (F002).** When the list is grouped, each
  catalogue heading is a native `<details>`/`<summary>` toggle (keyboard
  and screen reader support come with it) with a chevron and a visible
  focus ring. Sections start expanded. Which ones this browser has
  collapsed is remembered per device in localStorage
  (`client/src/preferences/preferences.ts` `collapsedCatalogues`, a persisted
  preference like the others); the server doesn't know about it. A
  lone, ungrouped catalog has a plain "Catalog" heading and no toggle.
- **Search (F003).** A "Search songs" box above the list, for everyone
  (non-hosts can browse too). A song stays visible when its title or
  artist contains the query, ignoring case, accents, punctuation and
  spacing (`client/src/catalog/song-search.ts`: "dont look" finds "Don't Look
  Down", "cafe" finds "Café"). While searching, a catalogue with no
  matching song is hidden and every section with matches is shown open,
  without changing the remembered collapsed state; clearing the search
  restores it. A status line under the box, announced politely to screen
  readers, reads "1 song matches", "N songs match" or, as the empty state,
  "No songs match"; it is empty when there is no query. The query is
  local only and clears when a song is picked or the modal closes.
  While the catalog shows, the modal is pinned to the top of the screen
  rather than centered, so it doesn't move as the list shrinks under
  the typing, and the search box takes focus on a device with a mouse
  or trackpad (not on touch, where the keyboard would cover the list)
  (feedback-prod-walkthrough-2026-11-28-4c03 F007).

**During playback** (feedback feedback-song-part-control-during-playb-dba8
F001/F002) the "Song & part" control stays in the bar and opens the same
modal; only the automatic open is Lobby-only. Opening it never stops or
resets anything. A **host** opening it while running **pauses** playback
(a plain Pause, the same as the bar's own), so they can look without the
band racing on; closing it doesn't resume, the host presses Resume. A
**non-host** opening it leaves session playback alone, since only the
host controls transport. Changing one's **own part** mid-song happens in
place with no stop: between instrument parts the tab switches track on
the same engine at the same position, and to or from the Lyrics part the
participant's own engine is rebuilt and rejoins at the session's current
position. Choosing a **different song** while playback is running or
paused needs a full stop and reset for everyone (there is no position to
resume in another song), so the host first gets an in-modal confirm,
"Switching to {song} stops playback for everyone and clears every part",
with Cancel and "Stop and switch"; confirming sends the `song-select`,
which the server treats as a Stop (infrastructure.md), returning everyone
to the Lobby. Re-selecting the current song, a server no-op, never asks.
In the Lobby (stopped), tapping a song sends at once, as before.

**Part-name display rule** (feedback part-name-instrument-ux F001;
`client/src/catalog/part-display-name.ts`): everywhere a part renders — the part
picker, the Participants list's selected-part sublabel, the Playback
View's "Playing: X" label, and the Settings Audio tab's Tracks group — the raw GP part name is
mapped to an `{instrument, detail}` pair with the **instrument extracted
and prominent** and the detail **de-emphasized** (smaller/dimmer, kept
not dropped). "Name (Instrument)" puts the performer in the detail
("M. Bellamy (Vocals)" → **Vocals** · M. Bellamy); bare instrument
phrases pass through whole ("Backing Vocals"). A trailing
roman-numeral/digit qualifier stays on the instrument line ("Keyboards
I" → **Keyboards I**, "M. Bellamy (Guitar II)" → **Guitar II** · M.
Bellamy — user direction 2026-11-26), while a comma qualifier becomes
the detail ("Guitar, lead" → **Guitar** · lead; "Ray Toro (Lead Guitar,
Gibson Les Paul)" → **Lead Guitar** · Ray Toro · Gibson Les Paul).
Instrument names are **unique per song**: whenever more than one part
shows the same instrument name, whatever its detail, each gets a number
on the instrument line in track order (**Backing Vocals 1** · Alex
Turner, **Backing Vocals 2** · Matt Helders; **Guitar 1** · lead,
**Guitar 2** · rhythm — user, 2026-11-28). A name with no recognizable instrument falls back to
the raw name whole, detail-less — the extraction dictionary is small
(guitar/bass/drums/vocals/keys/keyboards/synth/piano/strings/brass/
organ/percussion/tambourine,
case-insensitive) and grows from real feedback rather than aiming for
completeness. The part picker
includes a **Lyrics** option alongside the instrument parts — selectable
like any other part, but disabled when the song has no `.lrc` file
(datamodel.md `CatalogSong.lyricsLrc`). The in-tab lyrics overlay
(Playback View, below) is gated separately on `CatalogSong.lyricsTrackIndex`,
which is only present when the song's lyrics came from the source GP file
directly — a song whose `.lrc` came from the lrclib.net fallback has the
Lyrics part selectable but no in-tab overlay available on any instrument
part (pipeline.md).

**The Menu (`menu-consolidation`, user 2026-11-28).** One "Menu" control
(lucide `menu` icon) in the Bar holds what used to be four Bar buttons:
Settings, Help & About, the lyrics toggle and Leave session. The Bar is
**Song & part · Menu · Mute sound · transport · Ready**. Song & part stays its own
button: it's the main Lobby action, it auto-opens when you need to pick
something, and the host uses it for every song change, so folding it in
would add a tap to the most common action (user decision, 2026-11-28).

**Mute sound** (user 2026-11-30: "make it easy to mute the audio in the
app"). A Bar button for anyone, in the Lobby and in Playback, that
silences everything this device plays: the recording, the synth and the
metronome and count-in clicks. It sets alphaTab's `masterVolume` to 0 and
also `muted` on the recording's audio element, because iOS Safari ignores
an audio element's volume. Playback and the shared clock keep running.
It's a separate setting from the parts' own mutes in Settings › Audio, and
it doesn't change them. Unmuting brings back exactly what was audible
before. It's personal and kept on this device across reloads; the button
shows lucide `volume-2` ("Mute sound"), or `volume-off` in the riot
variant while muted ("Unmute sound"), like a part's mute.

One level of navigation, a list of sections: **People, Playback, View,
Lyrics, Audio** (Settings, below), then **Help** and **About**, with
Leave session and the account menu (Account & Sign-In) at the foot of
the list. Two layouts, split at **640px** viewport width
(`client/src/ui/layout-breakpoint.ts`; guess, 2026-11-28 — the narrowest
width where a side panel still leaves some tab beside it; the
alternative was the 500px phone threshold `tab-scale.ts` uses):

- **Desktop (≥640px): a side panel** on the right, from just under the
  position strip down to the Bar's real top (`--bar-height-live`), about
  38rem wide, with the section list as a sidebar and the section beside
  it. It leaves the tab visible, since many settings are tuned by
  watching the result (lyrics size, position and scrolling, theme, bars
  per row), and the Bar's transport usable. Non-modal (no
  `aria-modal`, no focus trap): a `dialog` named "Menu". People is the
  default section, as it was in Settings (guess). The current section
  carries `aria-current="page"` and its content opens with a heading.
  Switching sections replaces in place and adds no history. z-index
  1005: above the lyrics strip (1001), below modals, toasts and the
  connection banner (1010), so a start-negotiation modal or a toast is
  never hidden behind it. It stays open through Start, so the tab can be
  watched; opening Song & part, or a start-negotiation modal opening,
  closes it.
- **Phone (<640px): a full page** over everything, Bar included (z-index
  1150, below the Tooltip's 1200), `aria-modal="true"` with a focus trap.
  It opens on the list of sections (no section is current); tapping one
  opens its page, titled by a heading that takes focus, with a back arrow
  ("Back to menu") that returns to the list and focuses the section's
  list item.

**Back navigation goes through browser history**, so the system back
gesture works: opening the Menu pushes one entry; on a phone, opening a
section pushes a second. Back from a section returns to the list; back
from the list (or the desktop panel) closes the Menu. Every close from
inside the app (× "Close menu", Esc, Leave session, Song & part, a
start-negotiation modal) unwinds the entries it pushed, so the next
system back doesn't land on a stale Menu state.

**Focus and keys.** Esc closes the Menu from anywhere while it's open
(on a phone, from a section too), except during a pick from the tab,
when Esc cancels the pick instead. Closing returns focus to whatever
opened it, normally the Menu button, which carries `aria-expanded` and
`aria-controls`. Opening focuses the first (phone) or current (desktop)
section in the list.

**One native `<dialog>` in both layouts** (feedback-code-audit-2026-11-28-0502
F041), shown with `show()` like the Modals (Small Screens, below), not
`showModal()`: on a phone, `showModal()`'s top layer would draw over the
Tooltip (portaled to the body, z-index 1200) and make it inert. So the
phone page sets `aria-modal="true"` and traps Tab itself, as above. It
takes no close requests (no `closedby`): a phone's back gesture stays a
history back, so from a section it returns to the list instead of
closing the Menu, and Esc is handled as a key press.

**Leave session** lives at the foot of the Menu's list, a text button
with the `power` icon: rarely used, and better not tapped by accident
from the Bar. It closes the Menu (unwinding its history) before leaving.

**Help** and **About** are static content, no server round-trip
(`help-info-about-panel-in-nav-b`). About holds a shoutout and link to
`@coderline/alphatab` as the playback engine, a shoutout and link to
Songsterr as this app's inspiration, a link to the GitHub source
(`https://github.com/kinda-bad/sync-tab-scroll`), the sponsor link
(`https://github.com/sponsors/moui72`) and the version mark; it also
absorbed the old Info tab's one-paragraph overview (guess: the Menu
lists only Help and About). Help walks through using the app (create or
join a session, pick a song and part, ready up, the Menu). Landing has
no Bar and so no Menu; Help is reachable once in a session.

The persistent Bar no longer carries Leave session (above): leaving
closes the WebSocket connection, clears the
participant's persisted local identity (the code/displayName/participantId
`session-persistence.ts` stores for refresh-reconnect), and returns to the
Landing view so the participant can join or create a different session.
There is no separate server-side "left the session" protocol message —
this reuses the existing disconnect path (the same cleanup a lost
connection already triggers: readiness/host-succession handling,
infrastructure.md), just triggered deliberately by the client instead of
a dropped socket.

**Bar controls are icon-based** (`lucide-svelte`, adopted per constitution
Principle V rather than hand-rolled inline SVGs), reclaiming horizontal
space in the persistent bar: "Song & part" renders as a `ListMusic` icon,
the Menu control as a `Menu` icon (menu-consolidation; the Settings
gear, the Help `?`, the `MicVocal` lyrics toggle and Leave session's
`Power` left the Bar — Leave session keeps `Power` inside the Menu,
feedback-song-part-control-during-playb-dba8 F003; the exit-door
`LogOut`/`LogIn` pair stays on the account menu's actual Sign out/Sign in
actions, rendered as decorative icons beside their text; feedback F001),
and the host's
transport controls (Playback View, below) as tape-recorder-style symbols
(play/pause/square). In the Participants list, the host designation
renders as a `Crown` icon in place of the former "HOST" text badge, with
visually-hidden "Host" text keeping it announced (feedback F002).

**Accessibility rule (feedback F003)**: every icon-only control always
carries a non-empty accessible name — `Button.svelte`'s `iconOnly` mode
sets `aria-label` from the same `label` a text button would show, so
screen readers read the original wording even though no text is visibly
rendered. `title` and the Tooltip show that `label` too, unless the
control gives its own hover text through the `tooltip` prop (the pick
buttons: "Click a bar in the tab"); the accessible name stays the
`label` either way. Tooltips and `title` *complement* that name, never
substitute for it. Decorative icons (including icons inside labelled or
text-bearing controls, and status icons like the crown) are
`aria-hidden`, with adjacent or SR-only text wherever the meaning must
still be announced. Enforced by a sweep-style CT spec
(`client/src/ui/a11y-sweep.ct.spec.ts`) across the Bar, the Menu's settings sections
(including TrackRow's mute buttons), part picker, and participant list.
The native `title`
attribute alone is an unreliable *visible* hover cue (inconsistent timing
across browsers, and does nothing on touch screens); a dedicated `Tooltip`
component supplements it — shown on mouse hover (desktop) and on
long-press (touch), dismissing on pointer-leave or release/tap-elsewhere —
applied uniformly to every icon-only bar control listed above. A Bar
tooltip opens above the **whole Bar** (the Bar marks itself
`data-tooltip-boundary`), never over the Bar's own identity text: at
phone widths a tooltip just above its button covered the song title
(phone-playback-layout-fixes item 2). It is also clamped to the
viewport's width, so a long label near an edge isn't cut off.

**Settings** are the Menu's first five sections (above). Unlike the
song/part modal, the Menu is freely openable/dismissible with no
forced-open gating, and reachable from both the Lobby and the Playback
view — the theme toggle in particular needs to be reachable regardless of
whether playback has started. `SettingsModal.svelte` now renders just the
one section the Menu asks for (its name predates the Menu; renaming it
waits on the parallel settings tidy-up).

**Personal settings are persisted-preference stores.** Every personal,
this-device-only setting below (theme, bars per row, horizontal view, the
lyrics ticker's settings, the metronome, part mutes, and the song list's
collapsed sections) is one `persisted()` store (`client/src/preferences/persisted.ts`;
the stores themselves are in `client/src/preferences/preferences.ts`, the theme in
`client/src/preferences/theme.ts`), per constitution Principle I. The store is the
value's only source: a control sets it, which saves it, and whatever
depends on it (the live engine, the lyrics ticker and band, the document
palette, App.svelte) subscribes and follows, so nothing pairs a save with
an apply. Each keeps the storage key and format it has always had, so
stored settings carry over, and storage access is guarded the same way
for all of them (blocked or full storage keeps the value for the visit).

**Organized by what you're trying to do** (`settings-menu-reorganization`,
user 2026-11-27: "pick categories and tabs that actually make sense and
make sure settings are easy to find"). Five tabs, each named for a goal
rather than for who may change it: **People** (who's here, host
transfer), **Playback** (where a run-through starts, stops and points),
**View** (how the tab looks), **Lyrics** (the in-tab lyrics ticker) and
**Audio** (what you hear). They're sections in the Menu's list (no tab
strip any more); People is the default on desktop.

**Who can change a control is shown on the control**, not by which tab
it sits in: every host-only section label carries a small **"Host"**
badge (`.host-badge`, titled "Only the host can change this"), shown to
everyone. Non-hosts see the section's current value as a readout plus
"Only the host can change this." (or an equivalent sentence; the Playback
tab, all host settings, says it once at the top: "Only the host can change
these."), never a control they can't use, and never nothing — so a
non-host looking for Count-in finds it, sees it's on, and sees why they
can't flip it.
Personal sections carry no badge; their hints keep the personal scope
plain ("Only you hear your metronome.").

**Bars, not ticks.** The Lobby cursor and Early stop point take and show
bars, like the Start marker, each input labeled "Measure" on screen. Each bar input shows its current session value, and
goes back to 1 when that value is cleared (user, 2026-11-28); it changes
only when the session value does, so typing isn't overwritten. The server never parses the score, so the
client converts: `client/src/playback/bar-tick.ts` holds the loaded song's bars in
playback order (alphaTab's own `api.tickCache.masterBars`, repeats
expanded — Principle V; written bar starts until the MIDI exists),
published by `playback-engine.ts` once a score loads on this device and
cleared when the engine is torn down. The wire stays in ticks. A bar
names its first pass, the same rule as the Start marker. Until a song is
loaded on this device (the host hasn't picked a part yet), the bar input
and its Set button are disabled with the hint "Pick your part first, so
the song is loaded and bars can be counted.", Clear stays enabled, and
readouts fall back to "The host is pointing at a spot in the song." /
"The host has set an early stop point."

**Pick from the tab** (`pick-measure-from-tab`, user 2026-11-30). Each of
the three Measure inputs (Start marker, Early stop point, Lobby cursor)
has a crosshair button after it, host only, named "Pick start marker
measure from the tab", "Pick early stop measure from the tab" and "Pick
lobby cursor measure from the tab", with the tooltip "Click a bar in the
tab". It is disabled with its input, and whenever no song is loaded on
this device. A host on the Lyrics part has no staff to click, so the
buttons are disabled there with the hint "Pick an instrument part to pick
from the tab." Pressing one starts a pick:

- The Menu hides (it stays open underneath, keeping its section, its
  history entries and any typing in the other inputs; on a phone this
  uncovers the tab and the Bar), and a banner at the top of the tab says
  "Click a bar in the tab for the Start marker." (or "Early stop point",
  "Lobby cursor") with a Cancel button.
- A click on a bar puts the clicked beat's written bar number in that
  input (a repeated bar gives its written number; Set then applies the
  first-pass rule, as for a typed number). Picking only fills the input:
  it never presses Set, so a mis-click costs nothing, and it never seeks,
  so a stopped host's pick moves nobody's cursor. The Menu comes back on
  the same section (on a phone, the Playback page) with focus on the
  input.
- A pick works in the Lobby and during playback, in the paged and the
  horizontal view. It is local to the host's device: no message is sent
  until Set.
- On a mouse or pen, the bar a click would pick is outlined while the
  pointer is over it (the focus color, `--focus`, with a faint fill of
  the same; `client/src/tab/pick-hover.ts`). Touch has no hover, so no
  highlight. alphaTab only reports beats under a held button and its own
  selection highlight belongs to playback-range selection, so this is a
  small overlay placed from alphaTab's bounds lookup (Principle V).

**No search box.** With about fifteen settings across five goal-named
tabs, a search field would cost more space than it saves (guess,
2026-11-27; revisit if the list grows much past this).

**Inventory** — every setting and control, where it lives, and who can
change it:

| Control | Where | Who can change it | Scope |
| --- | --- | --- | --- |
| Participant list, readiness | Settings › People | — (readout) | everyone sees |
| Make host / Remove / Decline request | Settings › People | Host | session |
| Request to become host | Settings › People | Non-host, own row | session |
| Start marker | Settings › Playback | Host (badge) | session |
| Count-in | Settings › Playback | Host (badge) | session |
| Early stop point (bar) | Settings › Playback | Host (badge) | session |
| Lobby cursor (bar) | Settings › Playback | Host (badge) | session |
| Spotlight mode | Settings › Playback | Host (badge) | session |
| Theme (dropdown + light/dark) | Settings › View | Anyone | this device |
| Bars per row | Settings › View | Anyone (disabled while following the host) | this device |
| Bars per row — everyone follows me | Settings › View | Host (badge) | session |
| Horizontal view | Settings › View | Anyone | this device |
| Show lyrics (the in-tab ticker on/off) | Settings › Lyrics | Anyone | this device |
| Lyrics ticker font size, position, scrolling, anchor, measure markers | Settings › Lyrics | Anyone | this device |
| Audio source (Synth / Recording) | Settings › Audio | Host (badge) | session |
| Metronome: visual, audible | Settings › Audio | Anyone | this device |
| Tracks: mute, solo, mute all | Settings › Audio | Anyone | this device |
| Join code (copy) | Bar, identity | Anyone | — |
| Lobby status line | Bar, identity (Lobby) | — (readout) | — |
| Beat widget | Bar | — (readout) | — |
| Song & part | Bar (Lobby) | Song: host; part: anyone | session / own part |
| Menu (Settings, Help, About, Leave session, account) | Bar | Anyone | — |
| Mute sound | Bar | Anyone | this device |
| Start / Pause / Resume / Stop (Space also starts, pauses and resumes, below) | Bar | Host | session |
| Leave session | Menu, foot of the list | Anyone | own membership |
| Ready / un-ready | Bar, status | Anyone, own | own readiness |
| Sign in / Sign out / My catalogues | Menu, foot of the list, and Landing (`AccountMenu`) | Anyone; My catalogues for owners | account |
| Help, About | Menu sections | — (static) | — |

**Space is the host's transport key** (owner request 2026-11-30): in the
Lobby it starts, as Start does (once a song is selected); in Playback it
pauses or resumes, as Pause/Resume does. It is ignored while typing in a
text field, while any dialog (a modal or the Menu) is open, when held (key
repeat) or with a modifier, and for anyone but the host. A focused Bar
button doesn't take it: Space acts as above rather than pressing that
button. It never stops; Stop stays a click. During a pick from the tab
(above) the Menu is still open underneath, so Space is inert then too.

The tabs in detail:

- **People**: the live participant list (section label "Participants") with readiness state and
  Host Transfer controls (infrastructure.md), which differ by viewer and
  by row:
  - **Every row** shows which part that participant currently has
    selected — the instrument name (`Session.availableParts`, matched by
    `CatalogPart.trackIndex` against `Participant.selectedPart`) or
    "Lyrics" for the tab-less lyrics part — as part of the row's existing
    sublabel, alongside "HOST" when both apply (e.g. "HOST · Lead
    Guitar"). Same derivation the Playback View's own "Playing: X" label
    already uses (below), reused here rather than duplicated. Omitted
    entirely while `selectedPart` is still `null` — the row's readiness
    badge already reads `'no-part'` in that case, so there's nothing
    useful to add.
  - **The host** sees a "Make host" control on every other participant's
    row (never their own) — regardless of that participant's connection
    status; a disconnected participant's row still shows it, and clicking
    it is one of the ways a stale-target error (States, below) can
    surface. Clicking it immediately transfers host privileges to that
    participant, no confirmation dialog — consistent with this app's
    existing pattern of treating host actions as immediate and terse
    (e.g. re-selecting a song silently resets every participant's part
    choice). If that row also happens to have a pending request (below),
    clicking "Make host" grants it — there is no separate "Accept"
    control, since granting a request and delegating to that participant
    are the same action (infrastructure.md Host Transfer). A row with a
    pending request additionally shows a "Decline" control next to "Make
    host", for the host to reject the request without transferring.
  - **The host** also sees a "Remove" control alongside "Make host" on
    every other participant's row (never their own). Clicking it asks
    once more (feedback-prod-walkthrough-2026-11-28-4c03 F005): the row's
    Make host and Remove become "Confirm remove" and "Cancel", and go
    back by themselves after five seconds. Confirming removes that
    participant at once; it's an in-row question, not a browser dialog,
    and it keeps a mis-tap on a phone from dropping someone. The list
    updates for everyone the moment the resulting `session-state`
    broadcast arrives, same as the other actions on this list — no local
    optimistic update. The removed participant's own client detects this
    from that same broadcast and is sent back to Landing (see "Removed
    from session" under States, below).
  - **A non-host participant** sees a "Request to become host" control on
    their own row only. It's disabled (not hidden) while
    `Session.pendingHostRequest` is already set — to them or to anyone
    else — so the reason it's unavailable stays visible instead of the
    control silently disappearing.
  - **Every participant** (host or not) sees whichever row
    `Session.pendingHostRequest` currently points to render a pending-
    request indicator instead of that row's normal readiness display —
    interactive ("Decline", per above) for the host, a plain
    non-interactive label for everyone else. This follows from the
    feature's reliance on the ordinary `session-state` broadcast
    (Principle I) rather than a host-only side channel: everyone sees the
    same state, only the host's row-level controls are actionable.
  - The list updates for everyone the moment the resulting `session-state`
    broadcast arrives — no local optimistic update needed on any of these
    actions.

  This is the default tab, and it holds only the participant list.
- **Playback**: host-controlled run-through settings broadcast to everyone,
  each with a Host badge and a readout for everyone. The sections run in
  the order of a run-through (feedback-settings-playback-and-view-tabs-5d21
  F002, guess 2026-11-28): where it starts, the count-in before it, where
  it stops, then pointing at a bar and Spotlight. A non-host sees one note
  at the top, "Only the host can change these.", instead of one per
  section. **Every bar input has a visible "Measure" label** in front of it
  (a `<label for>`, kept on the same line as its input when the row wraps;
  F001), and its accessible name says the same ("Start marker measure",
  "Early stop measure", "Lobby cursor measure"):
  - **Start marker** (`per-song-default-start-point`, Host badge): the bar every Stop
    returns to (Default start point and start marker, above), shown to
    everyone ("Stop returns to bar 9." / "No start marker. Stop returns to
    bar 1."). For the host only, a wrapping control row with the Measure
    input, "Set start marker", and "Clear start marker", writing
    `Session.startMarkerBar` (datamodel.md; `null` = cleared) — the same
    input/Set/Clear shape as the early stop point and lobby cursor below. A host-only hint says picking a song sets it from the song's
    default start bar, and that clicking the tab while stopped moves
    everyone's cursor without changing the marker. Reset on song change to
    the new song's `defaultStartBar`.
  - **Count-in** (Host badge; moved here from Audio, F008): the host-only
    "Count-in" toggle, setting `Session.countInEnabled` (datamodel.md;
    wired to alphaTab's `countInVolume` in `playback-sync.ts`,
    infrastructure.md), with the hint "Everyone hears a bar of clicks
    before playback starts." Non-hosts see a readout instead ("Count-in is
    on for everyone."). The metronome is a personal preference and stays
    under Audio: a user-confirmed reversal (2026-07-04) of the original
    host-controlled `Session.metronomeEnabled` design, since each
    participant's own alphaTab instance generates the clicks locally, so
    nobody else is affected and the server has no reason to know.
  - **Early stop point** (`host-set-early-stop-point-for`, Host badge): a
    host-only control to stop early, after a chosen bar — the Measure
    input, "Set early-stop point" and "Clear early-stop point" — writing
    `Session.earlyStopTick` (datamodel.md; `null` = no stop point set) as
    the tick where that bar's first pass **ends** ("stop after bar N"). The
    readout, shown to everyone, reads "Playback stops after bar 16." or
    "No early stop point. Playback runs to the end of the song."
    While set, any tab content past that point renders visually
    de-emphasized (dimmed) for every participant, and playback
    automatically stops there for everyone the same way a manual host
    Stop does (infrastructure.md), rather than continuing to the song's
    actual end. Clearing it restores normal full-song playback and
    removes the de-emphasis. Resets to `null` on song change, same
    lifecycle as the lobby cursor/Spotlight mode.
  - **Lobby cursor** (Host badge): the readout (lets the host point at a
    bar for others to see before playback starts — visible to every
    participant, "Host is pointing at bar 12.") and, for the host only, a
    wrapping control row: the Measure input, "Set lobby cursor" and
    "Clear", with the hint "Points everyone at a bar before playback
    starts. It resets when playback starts." The bar is sent as the tick
    where its first pass starts (the same first-pass rule as the Start
    marker).
  - **Spotlight mode** (Host badge; its own section since F002, it used to
    share the lobby cursor's row): the host's "Spotlight mode: on/off"
    toggle. Non-hosts see "Spotlight is on: your view follows the host's
    cursor." or "Spotlight is off: you can look around the tab on your
    own."
    While Spotlight mode is on, the lobby cursor forces every
    participant's view to follow it; while off, each participant is free
    to browse their own rendered tab independently, and the lobby
    cursor's tick is shown only as an informational readout (not applied
    to anyone's view). Spotlight mode resets to off when playback starts,
    same as the lobby cursor itself resetting to null. A host-only hint
    under the toggle carries this in-UI ("Spotlight mode forces every
    participant's view to follow the lobby cursor. Off: it's just a
    marker — cursor position and Spotlight state both reset when playback
    starts.").
- **View**: how the tab looks, personal except the host's "Everyone follows me":
  - **Theme**: two orthogonal theme controls (`client/src/preferences/theme.ts`), per
    `brand.md`'s Themes section: a **theme** dropdown (a native
    `<select>` labeled "Theme", listing Riot — the default — Cyberpunk and
    Mono, so every choice is visible and any one is a single pick away;
    feedback-settings-playback-and-view-tabs-5d21 F003 replaced the old
    button that cycled through them) and the separate dark/light toggle, combining into one of six `data-theme`
    values (`dark`, `light`, `cyberpunk-dark`, `cyberpunk-light`,
    `mono-dark`, `mono-light`). Changing either control sets the theme
    preference (`themePreference`), which the app's CSS palette
    (`startDocumentTheme`) and the live tab notation both follow, so they
    switch together, and both choices persist across a refresh.
  - **Bars per row** (feedback-settings-playback-and-view-tabs-5d21 F004;
    replaced the "Just you" / "For everyone" pair): **one** labeled
    `role="group"` ("Bars per row") of "Auto" plus a small set of fixed
    counts (3–6), visible to **every** participant, setting your own
    layout: persisted client-side (`preferences.ts` `barsPerRow`,
    default **Auto**, stored meaning unchanged so no migration) and applied
    to the live tab at once (alphaTab's `settings.display.barsPerRow`,
    infrastructure.md Tab Rendering). Hint: "Only your tab layout changes."
    - **Everyone follows me** (sub-label, Host badge, host only): a toggle,
      "Everyone follows me: Off/On", that makes everyone else's layout
      follow the host's **own** Bars per row value, live, while it's on —
      `Session.hostBarsPerRow` (datamodel.md) holds the host's value
      (Auto included), re-sent each time the host changes it. Hint: "On:
      everyone else's tab uses your bars per row. Off: each person's own
      choice comes back." While on, the host's own hint reads "Everyone
      follows your bars per row, including each change you make."
    - **While following** (a non-host, toggle on; guesses 2026-11-28): the
      buttons are **disabled and show the host's value**, with "You're
      following the host's layout: 4 bars per row. Your own choice comes
      back when the host turns this off." (or "…layout: Auto."). The
      participant's stored choice is never changed, only shadowed, so it
      returns the moment the toggle goes off. The toggle survives a song
      change and turns off when someone else becomes host.
  - **Horizontal view** (`horizontal-scroll-view`): a personal toggle,
    visible to **every** participant, below Bars per row: persisted
    client-side (`preferences.ts` `horizontalView`, default
    **off**), its own self-contained row (`HorizontalViewSetting.svelte`).
    On, this participant's Playback View switches to the side-scrolling
    layout (Playback View, "Horizontal view" below) at once, rebuilding the
    engine in the other layout; nobody else's view changes. Bars per row
    doesn't apply while it's on.
- **Lyrics**: every lyrics ticker setting in one place, all personal and
  this-device-only, under a hint that only your screen changes and the
  Lyrics part's full lyric sheet keeps its own layout:
  - **Show lyrics** (menu-consolidation): the in-tab lyrics ticker on or
    off, "Lyrics: On" / "Lyrics: Off", first in the section. Was the Bar's
    lyrics toggle. Personal, this device only, as before; now persisted
    (`preferences.ts` `lyricsVisible`, key
    `sync-tab-scroll:lyrics-visible`, default on), which the in-tab ticker
    and the horizontal view's in-tab band follow from the moment they're
    built (the Lyrics part's own lyrics always show). Before this the toggle lived only in the engine and
    reset to shown on every new engine, so there was no stored
    preference to carry over. Disabled, never absent, when this
    participant has no ticker, with the reason as the hint under it
    (`client/src/lyrics/lyrics-availability.ts`): "Pick a part first.", "The
    Lyrics part shows the full lyric sheet instead.", "This song has no
    in-tab lyrics. Pick the Lyrics part to read them." or "This song has
    no lyrics." (the old accessible-name reasons, as sentences). While
    disabled it reads "Lyrics: Off" whatever the stored preference
    (nothing would show), and the stored preference is kept for parts
    that do have a ticker. The ticker settings below it (font size,
    position, scrolling, anchor, measure markers) are disabled too when
    the song or part can't show a ticker (the Lyrics part, or a song with
    no in-tab lyrics); before a song or part is picked they stay usable,
    so they can be set ahead of time
    (feedback-prod-walkthrough-2026-11-28-4c03 F006).
  - **Font size**: a personal lyrics ticker font size control, visible to **every**
    participant (not host-gated): four steps — small / medium / large /
    huge — persisted client-side like the theme/Metronome choices
    (`preferences.ts` `lyricsTickerFontSize`, default
    **medium**, matching the in-tab lyrics overlay's existing fixed size).
    Each step is a clearly noticeable jump from its neighbor, not a subtle
    scale. The steps run in even ratios (about 1.68× each) from small to
    huge: 0.85 / 1.425 / 2.385 / 4rem on small screens and 1.5 / 2.505 /
    4.19 / 7rem at ≥1024px. Huge was doubled and the middle steps
    re-spaced on user feedback (2026-11-27). Large is the default
    (owner, 2026-11-29: defaults match the band's own setup). Applies to the in-tab lyrics overlay's syllable text (Playback
    View, below) — has no effect on the tab-less Lyrics part's full lyric
    sheet, which uses its own fixed reading size.
  - **Position**: a personal lyrics ticker position toggle
    (`preferences.ts` `lyricsTickerPosition`), visible to **every**
    participant (not host-gated): top or bottom of the viewport,
    persisted client-side like the theme/Metronome choices (default
    **bottom**, today's behavior). Applies to the in-tab lyrics overlay
    ticker only; no effect on the Lyrics part's full lyric sheet.
    **Top takes its own space (2026-11-27)**: at the top, the strip is
    no longer laid over the top of the tab. Space for it is reserved at
    the top of the tab view, so the tab starts beneath it, and
    auto-scroll (cursor follow, Spotlight's seek alike) brings the
    current bar's row in just beneath the strip, never behind it —
    alphaTab's own `player.scrollOffsetY`, kept equal to the strip's
    bottom edge. Both follow the strip's real height, which grows with
    the font-size preference (the strip no longer clips the larger
    desktop sizes). Rows above the current one still pass under the
    strip as the page scrolls, as under any pinned header. Bottom stays
    an overlay: auto-scroll aligns the current row to the top of the
    viewport, so a bottom strip never covers it, and the tab view's
    reserved bottom padding lets the last rows clear it at the end of a
    song. That padding also follows the strip's real height (plus the
    bar and gap beneath it), so it holds at the larger font sizes.
  - **Scrolling** and **Anchor** (`lyrics-ticker-scroll-modes`): personal
    controls for how the ticker moves — Scrolling: "Smooth" (default
    since 2026-11-28), "Every syllable", "At the edges" or "One line at a
    time"; Anchor: "Center" (default) or "Left", shown only when Scrolling
    isn't Smooth — each in a labeled `role="group"`, persisted
    client-side (`preferences.ts` `lyricsTickerScroll`,
    `lyricsTickerAnchor`), which the live ticker follows at once. Hints describe the chosen
    scrolling and say Left shows more of what's coming. Behavior:
    Playback View, "Scroll modes", below.
  - **Measure markers**: two personal toggles in one labeled
    `role="group"`, visible to **every** participant (not host-gated):
    **"Bar lines"** (the vertical line at each measure boundary) and
    **"Bar numbers"** (the measure's number), each on or off on its own
    (feedback-settings-playback-and-view-tabs-5d21 F005; until then one
    toggle drew both). Persisted client-side
    (`preferences.ts` `measureBarLine`, `measureBarNumber`, both default
    **off**), which the live ticker and band follow at once. They apply wherever
    markers are drawn: the in-tab lyrics ticker in every scrolling style
    (the step-by-step strip and Smooth's band) and the horizontal view's
    band (Playback View, below). Bar numbers are drawn smaller than the
    words (about half their size), in their own rail above them, never on
    the lyric line; while they're on, the strip (or band) makes room for
    that rail, and in whole-line mode each wrapped row has its own (user
    feedback 2026-11-28). Hint: "Marks where each bar starts in
    the lyrics: a line, the bar's number, or both." **Migration**: a part
    with no stored value of its own falls back to the old single toggle,
    so an old "on" shows both and an old "off" shows neither; the next
    change retires the old key, first writing the other part's migrated
    value into its own key (`persisted()`'s `legacyKey`). Has no effect
    on the tab-less Lyrics part's full lyric sheet.
- **Audio**: what you hear. The session's sound first (host), then your
  own mix (personal):
  - **Audio source** (Host badge): shown only for a recording-capable song
    — Synth or Recording for the host (disabled while playback runs,
    "Stop playback to change the audio source."), a read-only "Audio
    source: Recording (set by host)." for everyone else.
  - **Metronome**: two personal toggles in one labeled `role="group"`
    ("Metronome"), visible to **every** participant (not host-gated)
    (feedback-settings-playback-and-view-tabs-5d21 F007; until then one
    toggle drove both): **"Visual"** — the beat widget's playback mode
    (Count-In & Metronome Beat Widget, below) — and **"Audible"** — the
    click, applied to this participant's own alphaTab instance immediately
    (`metronomeVolume`) whether visible or headless. Persisted client-side
    (`preferences.ts` `visualMetronome`, `audibleMetronome`, both default
    **off**; the live engine follows the audible one); a hint
    makes the scope plain ("Visual pulses the beat widget on every beat;
    Audible plays a click. Only you see and hear your metronome."). **In
    recording mode** the Audible toggle is hidden and replaced by "The
    audible metronome isn't available while playing the recording."
    (the library reason isn't given); Visual stays, with its own hint
    ("Visual pulses the beat widget on every beat. Only you see it."). **Migration**: a
    setting with no stored value of its own falls back to the old single
    toggle, so an old "on" keeps both on and an old "off" keeps both off;
    changing either retires the old key, first writing the other
    setting's migrated value into its own key.
  - **Tracks**: personal per-part mute controls, visible to **every**
    participant (not host-gated). Parts the band doesn't play
    (`CatalogPart.unused`) are listed last, under a "Not played by the
    band (muted at first)" note, and **start muted**: a part's mute
    preference defaults to on when it is unused, so it applies only until
    this device mutes or unmutes it (preferences.ts `mutedByDefault`; the
    engine applies the same default to its synth track). Each part is on
    its own row rather than sharing one flex-wrapped row of buttons. **Each part row is exactly one
    line** (`TrackRow.svelte`; feedback settings-tracks-rows F001/F002),
    listing every part in `Session.availableParts` rendered through the
    part-name display rule (Lobby View, above — instrument prominent,
    detail de-emphasized): a **display-only label** (not a
    button/interactive element) that **never wraps** — when its content
    overflows the row it scrolls marquee-style in a **bounce** pattern
    (scroll to the end, pause, return; less distracting in a settings list
    than a continuous loop), with the animation active only when DOM
    measurement shows real overflow (content vs. container via
    `getBoundingClientRect`, the same plain-DOM idiom the lyrics ticker's
    centering uses) — a fitting label never animates; a **small icon-only
    mute button** — lucide `volume-2` while audible, `volume-off` while
    muted — using `Button.svelte`'s existing iconOnly + tooltip idiom (the
    full "Mute/Unmute «part»" wording stays as the accessible name); and
    "Solo", which **stays a text button** (user decision). Muting a part calls
    alphaTab's own `api.changeTrackMute()` against that participant's
    already-loaded full mix (Playback View, above) — nothing is added to or
    removed from what's loaded, only which already-loaded tracks are
    audible. **Personal and client-local only**, same reasoning as the
    Metronome toggle in Preferences: every participant's mix is fully
    independent, so a mute choice can only ever affect that one
    participant, never anyone else's — there is no session-level mute.
    Persisted like the theme/metronome choices, but keyed per song *and*
    track (a mute choice for "Bass" on one song must not silently carry
    over to a different song's differently-indexed "Bass"). A participant
    **may** mute their own currently-selected/rendered part — no
    restriction; some practice workflows want to hear only the backing
    while reading their own tab. Hint text makes the personal scope plain
    ("Only you don't hear muted parts — everyone else still does."). In
    recording mode the whole list and "Mute all" give way to the
    recording reason (Playback View, "Recording-mode carve-out", below).
    Each row also carries a "Solo" control alongside its mute toggle:
    clicking it mutes every other available part except that one (calling
    `api.changeTrackMute()` per part, same mechanism as the individual mute
    toggles), leaving only the soloed part audible. Personal and
    client-local only, same scope/persistence as the mute toggles above —
    not a session-level solo. Soloing one part doesn't touch the mute
    toggles' own persisted state for parts other than the ones it silences;
    un-soloing (clicking "Solo" again, or muting/unmuting individual parts
    afterward) is a plain mute-state change like any other, not a tracked
    "solo mode" the UI has to remember separately.
    The group also carries a **"Mute all"** control
    (`mute-all-parts-button`): one action muting every part's MIDI audio
    at once while the count-in and metronome clicks stay audible (those
    come from alphaTab's `countInVolume`/`metronomeVolume`, not track
    channels, so track-muting never silences them). Same
    personal/client-local scope and per-(song, track) persistence as the
    per-part toggles; mechanically it's the same batch
    `api.changeTrackMute()` application the Solo button already uses,
    applied to all parts — not a new mute state. Un-muting afterward is a
    plain per-part change (or pressing the control again toggles all back
    on) — exact affordance is implementation-time judgment, consistent
    with the single-line row layout below.

Clicking "Start" closes the song/part modal if it's open. The desktop
Menu stays open (the side panel is for watching the tab); the phone Menu
covers the Bar, so Start can't be pressed with it open.

The Lobby view body is empty: its old heading and hint became the Bar's
Lobby status line (above).

### Default start point and start marker

`per-song-default-start-point` (datamodel.md `CatalogSong.defaultStartBar`,
`Session.startMarkerBar`). A song can name the bar its run-throughs start
at, for a band that never plays the intro (first user: 1979, bar 9). The
session holds that as a **start marker**: a host-controlled bar, kept in
server state so every participant agrees on it. It applies while stopped, in
the Lobby, before Start:

- **Selecting a different song** sets the marker from that song's
  `defaultStartBar` (or clears it when the song has none), parks everyone's
  tab cursor at the marker instead of bar 1, and Start plays from there.
  Re-selecting the song that's already selected changes nothing, so a
  cleared marker stays cleared; to restore it, the host sets it again (or
  picks another song and comes back).
- **Every Stop** (manual, an early-stop point, or the song's end) returns
  to the marker while it's set. Once the host clears it, Stop returns to bar 1 for the
  rest of that song in this session.
- **Playback doesn't loop.** When the song reaches its end, the host's
  client sends the same Stop as the Stop button, and everyone returns to
  the Lobby. Until that Stop arrives, each participant's tab holds still at
  the end rather than starting over (user feedback 2026-11-27).
- **The host controls the marker** from the Menu's Settings › Playback section
  ("Start marker", below): set it to a bar, or clear it. Clearing it while
  stopped also sends everyone back to bar 1. Setting it while stopped moves
  everyone there. Non-hosts see where Stop returns to but can't change it.
- **Host clicks while stopped move everyone.** Clicking anywhere in the tab
  while stopped (bar 1 included, to play the intro) moves every
  participant's cursor there, and Start plays from it — the host controls
  the starting position. It holds until the next Stop or song change and
  doesn't change the marker. It isn't redone on a part or audio-source
  switch.
- **Recording mode** starts the recording at the matching moment: the tick
  is mapped through the song's `syncPoints` by alphaTab.
- **Lyrics** follow the parked position (both the ticker and the lyrics
  view are position-driven); starting before the first lyric shows the
  usual placeholder until the first syllable. Once a syllable has been
  sung, the placeholder doesn't come back: parking before the first lyric
  moves the ticker to that bar (Playback View, "Empty bars center").

Mechanics: the server holds the marker as a bar and can't map it to a tick
(it never parses the `.gp`), so the host's client does, once its engine is
ready, and sends an ordinary `seek`. A Stop therefore lands on bar 1 for a
moment, one round trip, before everyone moves to the marker. A host with no
part picked has no engine, so the marker isn't applied until they pick one.
A marker past the end of the score is ignored.

## Playback View

Two renderings depending on the participant's selected part, both backed by
their own `@coderline/alphatab` instance (infrastructure.md) so every
participant's clock, drift correction, and metronome/count-in audio work
identically regardless of which one they're on:

- **Instrument part selected**: the part's tab is rendered live by a
  visible alphaTab instance. The exact beat being played is shown by
  alphaTab's own native cursor overlay (`.at-cursor-bar`/`.at-cursor-beat`)
  — drawn from the same render pass as the staff itself, not a separately
  computed overlay, so it can't drift out of position relative to the
  notation the way a precomputed layout-derived cursor could.
  **Cursor follow on Start (2026-11-27)**: every Start, the first after
  loading a part included, scrolls the cursor's row into view at once,
  with or without a start marker, in synth and recording mode. alphaTab
  follows the cursor by row and skips a row it believes it already
  scrolled to; a render after load could leave the parked row marked as
  scrolled although the page had moved since (the Lobby's content goes
  at Start), so the first Start didn't scroll until the next row. The
  engine force-scrolls on each Start with alphaTab's own
  `scrollToCursor()`, which also clears that memo. An optional
  lyrics overlay shows as a single-line horizontal ticker
  fixed to the top or bottom of the viewport (per the personal "Lyrics
  ticker position" preference; default top since 2026-11-29), switched on or off by the
  personal **Show lyrics** setting in Settings › Lyrics (above;
  menu-consolidation moved it off the Bar). The setting is **always
  visible, never absent**: when no ticker is available it renders
  disabled with the reason as its hint — the tab-less Lyrics part (the
  full sheet replaces the ticker), or a song with no GP-sourced lyrics
  track (`CatalogSong.lyricsTrackIndex` absent), whose reason points at
  the Lyrics part if the song still has a line-timed `.lrc`
  (feedback-song-part-control-during-playb-dba8 F004: the ticker needs
  per-syllable timing, which an `.lrc` alone doesn't give). Disabled with
  a reason, not absent: feedback-icon-refresh-a11y-39d8 F006, a control
  that vanishes reads as a bug.
  Turning the strip off hides it **entirely** — both the syllable text
  and the strip's own background band/reserved layout space — not just
  the words, leaving nothing behind. Syllable text and tick position
  are read live off `CatalogSong.lyricsTrackIndex`'s beats (not the
  currently-viewed instrument track's own beats, which is usually a
  different track entirely), flattened into one continuous stream. By
  default the strip never wraps to multiple lines (Scroll modes, below,
  has the alternatives) — as syllables advance it scrolls
  right-to-left, snapping (not continuously gliding) so the currently
  active syllable, styled via alphaTab's `.at-highlight` role, is
  re-centered on each syllable change; the centering uses plain DOM
  measurement (`getBoundingClientRect()` against the ticker's own
  rendered layout, not an alphaTab bounds lookup) and is recomputed on
  window resize. Before any real syllable has activated — from the
  ticker's very first render, e.g. while still in the Lobby — a centered,
  highlighted "…" placeholder is shown instead of a left-aligned/empty
  strip, so there's no initial jump once the first syllable actually
  activates. This is a one-way transition: once the first real syllable
  activates the placeholder is hidden permanently for that participant's
  session, never shown again even if playback is later paused mid-song.
  This overlay is custom client logic, not alphaTab's native lyrics
  rendering — alphaTab only draws lyric text natively on the track that
  actually carries it, which usually isn't the instrument track a
  participant is viewing.

  **Measure markers (two personal preferences, bar lines and bar numbers,
  both default on since 2026-11-29 — Settings › Lyrics, above)**: when enabled, a vertical
  line, the measure number, or both are interleaved into the syllable strip at each measure
  boundary, reusing the local-tempo/time-signature measure-duration math
  the Gap timing indicator (below) already computes from the headless/
  visible instance's own loaded score. Unlike syllable spans, which lay
  out by text-flow width rather than a continuous tick-to-pixel mapping,
  a marker's position is only well-defined by inserting it into the
  syllable sequence at the correct tick-sorted point, not by computing an
  absolute coordinate — so a marker sits between whichever two syllables
  (or the placeholder) straddle that measure's start tick. A bar with no
  syllable start would then have no width of its own, so while bar
  numbers are shown its marker keeps a minimum width, just room for its
  own number: a run of wordless bars shows its numbers side by
  side, never one number on top of the next (owner report 2026-11-29,
  Cracker "Low" bar 29). With bar numbers off it takes only its line's
  room (owner, same day). Purely a
  personal orientation aid — it does not affect syllable
  highlighting/centering, which continues to index only the real
  syllable stream.

  **Repeats (2026-11-27)**: the strip follows the playback order, not
  the notation. A repeated section's syllables (and measure markers,
  with their notated numbers) appear again for each pass, and everything
  after a repeat sign activates when it is actually played
  (infrastructure.md In-Tab Lyrics Overlay). When the tab writes
  different words for a later pass (a per-pass lyric line, feature
  per-pass-lyrics), that pass shows its own words; the same goes for the
  horizontal view's lyrics band and the lyric sheet (from the `.lrc`).

  **Current bar (2026-11-27)**: the marker of the bar playback is in is
  shown brighter than the others — full-strength `--ink` (bold, full
  opacity) instead of the markers' dimmed `--ink-dim` — in every theme;
  `--riot` stays the sung syllable's color. It follows the playback order,
  so on a repeat's second pass that pass's own marker is the current one.

  **Bar-line clearing (2026-11-27)**: the word highlight clears at every
  bar line. A syllable stays highlighted only within the bar it starts
  in, and the next one lights when it starts. So a bar with no syllable
  start, or one whose first syllable comes later in the bar, shows no
  highlight until then. There are no per-syllable end times, so a
  syllable still being held across the bar line loses its highlight
  there. This replaces the first version, which cleared only in bars with
  no syllable start, so entering a bar whose first syllable came later
  re-lit the previous word (user feedback). The pre-singing placeholder
  is unaffected.

  **Empty bars center (2026-11-27)**: entering a bar with no syllable
  start, after the first syllable has been sung, moves the strip to center
  that bar, so the words after a long break are visible just right of
  center (user feedback). With measure markers shown (either part), the
  bar's marker is centered. Without them, the boundary before the next word is. The strip
  holds there through any further empty bars (moving marker to marker
  when markers are shown) until the next syllable starts, which centers
  as usual. A bar whose first syllable starts later in the bar doesn't
  move the strip. This applies whether or not
  the measure markers are shown. A position **before the first
  syllable**, once it has been sung (a Stop parking at bar 1, or a
  click-to-seek into the intro), is held the same way: the placeholder is
  gone for good, so the strip puts that bar's marker on the anchor
  (markers shown) or the boundary before the first word (owner report
  2026-11-29: Stop, and a seek into a wordless intro, used to leave the
  strip where playback had left it).

  **Scroll modes (`lyrics-ticker-scroll-modes`, 2026-11-27)**: two
  personal preferences (Settings › Lyrics, above) change how the strip
  moves. Center with Every syllable is the behavior described above; the
  default since 2026-11-28 is Smooth (below), which has no anchor (user,
  2026-11-28: the horizontal view's lyrics "look great", so the paged
  view's ticker should use the same thing). A device that had already
  saved another style keeps it. Everything here applies to the in-tab ticker only — not the
  Lyrics part's full lyric sheet, nor the horizontal scroll view, which
  scrolls lyrics past its own fixed playhead.
  - **Anchor** — where the highlighted syllable is placed: **Center**
    (its center on the strip's center line) or **Left** (its left edge
    15% of the strip's width in from the left edge, leaving room for the
    word just sung while showing most of a strip of what's coming).
    Everything that "centers" in the paragraphs above goes to the anchor
    instead: the pre-singing placeholder, the active syllable, and an
    empty bar's marker (its left edge with the Left anchor) or the
    boundary before the next word.
  - **Scrolling** — **Smooth** (`glide`): the horizontal view's lyrics
    band (Horizontal view, below) fills the ticker strip: every syllable
    sits on one line by its position in the song and the line slides
    right to left, extrapolated per animation frame, so each syllable's
    left edge reaches a fixed playhead line (the view's `--live` line, a
    quarter of the way in) as it is sung. Same highlight and bar-line
    rules, same measure markers (a line, a number or both at each bar, per
    the two settings). The strip keeps its
    position, background, font-size steps and height (its step-by-step
    track stays in it, hidden and idle, to hold the height the text
    needs, so the reserved space at either position is unchanged).
    Anchor doesn't apply: the playhead's quarter-way position leaves three
    quarters of the strip for what's coming. No pre-singing placeholder;
    the first words simply approach the line. Unlike the horizontal
    view's band, a bar with no syllable start is shortened to 1em of the
    band (or just room for its number while bar numbers are shown), so the
    band slows through a break and the words after it come into view: at
    a large font a whole 4/4 bar is about a phone's width, and a long
    intro otherwise showed nothing but the next bar's number (owner
    report 2026-11-29, Cracker "Low"). Each syllable still reaches the
    line as it is sung. **Every syllable**
    (`constant`): the strip moves to
    put each new syllable on the anchor, as above. **At the edges**
    (`edge`): the strip holds still while the highlight walks along it,
    and pages only when the highlighted syllable comes within 10% of the
    strip's width of its right edge (or is off its left edge, after a
    seek back): the strip then slides (the same 0.25s transition) to put
    that syllable on the anchor. Entering an empty bar still moves the
    strip, as above — a break is when the reader's eyes are free. A
    resize, a font-size, position, marker or anchor change re-anchors
    the current syllable at once. **One line at a time** (`line`): the
    strip shows the current lyric line and the next one below it, using the song's own line
    breaks (`CatalogSong.lyricLineBreaks`, regrouped after repeats are
    unrolled, so a repeated line is shown again on each pass; a per-pass
    lyric line's words form their own lines, split at that line's own
    breaks). The line
    is laid out rather than scrolled — centered, or left-aligned with the
    Left anchor — and the highlight moves through it. The next line
    replaces it when its first syllable starts, or earlier, on entering
    an empty bar, so the words after a break show during the break. A
    line too long for one row **wraps** onto more rows. The
    **next line** shows too, starting on its own row below the current
    one, dimmed and at 70% size, so the singer can read what's coming
    (owner request 2026-11-30); its measure markers show with it, dimmed.
    The last line has none below it. A line wraps only between words,
    never inside one (a word's syllables stay on one row), unless a word
    is wider than a whole row by itself: then it breaks between its
    syllables rather than being cut off at the strip's edges. A word the
    tab splits into syllables (`se-` `cret`) shows without the `-`, in
    every mode and in the horizontal view's band, and the highlight still
    moves syllable by syllable. In the step-by-step modes (`constant`,
    `edge`, `line`) the syllables also sit flush, so the word reads
    whole. In Smooth and the horizontal view's band each syllable keeps
    its own sung position, so a split word can show with gaps between
    its pieces. **Steady
    height**: the strip keeps one height for the whole song, the tallest
    current-and-next pair's, so the tab beneath a top strip doesn't move
    as lines change; it is recomputed only on a width, viewport-height,
    font-size, marker or scroll-style change (and once the web font
    loads). That height, padding included, is capped at a third of the
    viewport: a pair that would exceed it shows its lines smaller, a step
    at a time, each step shrinking whichever line of the pair is wider at
    that moment (neither below half size), the other lines unchanged. It
    is measured with the current line all bold, so the sung (bold)
    syllable never adds a row. Each row carries its own bar-number rail,
    sized with its text. Before the first syllable the strip shows the placeholder followed by
    the first line, with the second below.
  - **Unchanged in every mode**: bar-line highlight clearing, the current
    bar's marker style, and the placeholder's one-way hiding. In line
    mode a measure marker shows with the line of the syllable it sits
    before.
- **Lyrics part selected**: no tab is rendered — this participant's
  alphaTab instance runs **headless** (no visible staff at all), driving
  only audio (metronome/count-in) and the shared clock. **Reworked
  2026-07-06**: the full lyric sheet — every line from
  `CatalogSong.lyricsLrc`, not just the current one — is shown at once,
  vertically stacked, scrollable, and populated **immediately when the
  view loads, before playback ever starts** (previously blank until the
  first line's timestamp passed during playback, which read as broken
  during a song's instrumental intro). The currently-active line is
  highlighted (same active/base color roles as the in-tab ticker's
  syllable highlight — brand.md) and the view auto-scrolls to keep it
  roughly centered as playback advances, replacing the prior
  one-line-at-a-time karaoke display. Before playback starts (or before
  any line's timestamp has passed once playing), the first line is
  highlighted as the upcoming one, so there's always a legible, non-blank
  sheet visible — never an empty screen waiting for the first cue. This
  is a custom view, not alphaTab's native lyrics rendering with notation
  hidden — alphaTab lays lyric text out as part of its normal paginated
  bar-by-bar score grid, which would produce small per-bar lyric
  fragments wrapping across rows, not a single readable scrolling sheet.

  **Line text and timing (2026-11-27)**: when a line's text is the raw
  GP lyric line (a tab-sourced song whose raw lyrics carry their own line
  breaks, pipeline.md), it is shown without GP's dispatch markup: `+`
  holds are dropped, a `+` joining two words reads as a space, and `-`
  syllable splits are joined back into words. lrclib line text is shown
  as written. Line times are compared on the tab's own timeline: an
  lrclib `.lrc` (recording time) is converted through the song's sync
  points when it has them (infrastructure.md Lyrics time base); a song
  with neither a lyric track nor a recording keeps its lrclib times as
  they are.

  **Gap timing indicator (2026-07-06)**: `CatalogSong.lyricsLrc`'s blank
  "gap" lines (pipeline.md — a blank-text line marking a real line's end
  timestamp) mark instrumental gaps between two real lines. When a gap's
  real-time duration exceeds one measure — computed from the headless
  instance's own loaded score at that point in the song (the actual
  local tempo/time-signature via alphaTab's own tick/tempo data, not
  `CatalogSong.bpm`, which stays display-only per its existing
  datamodel.md note) — a gap-indicator line is inserted between the two
  real lines: four dots ("...."), each lighting up in turn on the 4 beats
  immediately preceding the next line (same local-tempo derivation), and
  a separate bar positioned directly above the upcoming line that drains
  continuously over the gap's full duration (brand.md — a theme-styled
  device distinct from the persistent Bar's own readiness/progress
  indicator). Gaps of one measure or shorter get no special treatment —
  the sheet just continues to the next line as before.

**Horizontal view (personal preference, 2026-11-27,
`horizontal-scroll-view`)**: the tab shows as one long staff scrolling right
to left past a fixed playhead, instead of wrapped rows scrolling down the
page, the way practice apps like Yousician do. The playhead is a vertical
line a quarter of the way in from the left, across both bands; the sheet
moves under it smoothly and never jumps (except back to a repeat's start,
below). infrastructure.md Tab Rendering has the alphaTab settings.

- **Bands**: the view fills the screen between the position strip and the
  Bar, sized by the Bar's real height (it's taller than its 3.5rem
  minimum), with the same space kept free below the view so the page can
  always scroll it fully into place. Everything else pinned above the Bar
  (the bottom lyrics strip, toasts, the page's and the Lyrics sheet's
  bottom padding) uses the same real height, so a Bar that wraps onto
  several rows at phone width never covers them (user, 2026-11-28). The lyrics band sits above the tab and takes about a third of the
  height, the tab the other two thirds (a starting point to tune). With no
  lyrics (toggled off, or a song with no lyric track) the tab takes the
  whole height. The staff is scaled to fit its band's height, both ways:
  it shrinks (down to 60% of its starting scale) so it never scrolls up
  and down, and grows (up to 3x, user 2026-11-28: "the tab though is
  tiny") so it uses the band rather than sitting small in its middle. At Start the view is scrolled fully into view.
- **Lyrics band**: replaces the single-line ticker in this view. The same
  syllables, in playback order, sit on one line by their position in the
  song, spaced apart only as much as their text needs, and slide right to
  left so each one reaches the playhead as it is sung; the sung syllable
  is highlighted with the ticker's rules (bar-line clearing; measure
  markers, when on, are lines at each bar). It follows the lyrics font
  size preference; the ticker's position, Scrolling and Anchor settings
  (`lyrics-ticker-scroll-modes`) apply to the in-tab ticker only, not to
  this band, which always glides past the fixed playhead. (The paged
  view's ticker uses this same band in its default Smooth style.)
- **Lyrics part**: the same layout with no tab band: the band alone,
  larger and vertically centered, with its own playhead, in place of the
  stacked sheet. Built from the song's GP lyric track when it has one,
  else from the `.lrc` lines by time. The sheet's gap indicators don't
  carry over.
- **Host settings**: bars per row (yours or the host's, when everyone
  follows the host) is ignored (a single line has no rows). The start marker, Spotlight, and the host's click-to-seek
  all work, and each brings the chosen beat under the playhead while
  stopped. The early-stop point dims the sheet from the stop beat onward,
  scrolling with it, instead of the paged view's bottom-third scrim.
- **Repeats**: the lyrics band reads forward through repeats; the tab lays
  each written bar out once (alphaTab has no unrolled layout), so the
  sheet jumps back to the repeat's start when playback does.
- **Phones in portrait**: the view needs landscape. On a phone-width
  screen in portrait, in the Playback View (the Lobby stays usable), a
  prompt covers the tab area ("Turn your phone
  sideways for the horizontal view."), never the Bar, with a "Use the
  paged view instead" button that turns the preference off. The client
  also asks for a landscape lock (`screen.orientation.lock`), which most
  browsers only grant in fullscreen, so the prompt is the real mechanism.
  Portrait support is to be revisited.

Every participant's alphaTab instance loads and plays the **full
multi-track mix** by default — every instrument's MIDI notes, not just the
part they've selected to render/follow (`Participant.selectedPart` scopes
which track is rendered and drives the shared clock, not which tracks play
audio; alphaTab's own `trackIndexes` load parameter governs rendering only,
per its own API contract). This is true regardless of whether a
participant has an instrument or the tab-less lyrics part selected. A
"Mute parts" preference (below) is the only thing that silences individual
tracks in that mix, and it is personal — see below.

**Recording-mode carve-out** (`sync-tabs-to-real-audio`). The paragraph
above describes the **synth** audio source, the only source for songs with
no recording. Where a song ships an operator-supplied recording
(`CatalogSong.recordingPath` + `syncPoints`, datamodel.md), selecting it
puts the session on the **recording** source by default, and the host may
switch it to the synth (`default-to-recording-source`, 2026-11-27 — this
reverses the earlier "synth stays the default" stance, at the user's
request: a real recording is what the band wants to hear when there is
one). The host's synth choice holds for that song only; picking a
different song applies the default again, since a source choice made for
one song's recording has no meaning for another's. Count-in is ignored
while on the recording (below), so a recording-defaulted song starts
without one even if the host's Count-in toggle is on. This is a scoped carve-out of the full-mix decision, not a
reversal: the multi-track mix still loads and still renders — it simply
doesn't *sound*; the recording does.

Audio source is a **session-wide, host-controlled setting**
(`Session.playbackSource`), in the same family as `countInEnabled` —
**deliberately not a per-participant preference.** A per-participant
version was designed, then rejected on measurement
(`research-recording-mode-drift-2026-07-19-b7c2.md`): a session mixing
synth and recording listeners cannot be held in audible sync, because
forcing two clients' *reported* positions to agree produces audible
separation equal to the difference in their reported-vs-real-audio
latencies — ~0 for a recording client but unknown and plausibly ~275ms
for a synth one. Aligning them would *create* an offset rather than
remove one. Everyone-on-the-same-source removes that failure mode by
construction, and is why no mixed-session warning UI is needed: the
state it would warn about cannot arise.

Because alphaTab cannot mix synthesized audio with a backing track, a
session in recording mode suspends every synth-channel control for all
participants:

- **Per-part mute/solo** and **"hear only my part"** — the Tracks group's
  parts list and its "Mute all" button are hidden and replaced by the
  reason ("Unavailable while playing the real recording — it is a single
  mixed track."), rather than shown disabled above it or left silently
  inert (feedback-settings-playback-and-view-tabs-5d21 F006). Stored mute
  choices are kept for when the session returns to the synth.
- **Count-in** — ignored in recording mode; the recording's own intro
  *is* the count-in. The host's count-in toggle stays meaningful for
  when the session returns to the synth source.

**Metronome preference stays interactive in recording mode**
(feedback-recording-mode-metronome-lock-reconsidered-c415 F001 —
reconsideration of the prior "disabled, same treatment" stance above).
The personal **visual** metronome (Settings › Audio, above) stays
available during recording playback: the beat widget (Count-In &
Metronome Beat Widget, below) is independent of audio, so a participant
can still turn it on or off regardless of audio source. The **audible**
metronome can't play over the recording — alphaTab cannot mix synthesized
audio with a backing track (upstream #1961, infrastructure.md) — so since
feedback-settings-playback-and-view-tabs-5d21 F007 its toggle is hidden in
recording mode behind a short note, and its stored value is kept for when
the session returns to the synth.

The source control is host-only and lives with the other host playback
controls, appearing only for a song that is actually recording-capable.
Participants see the current source but cannot change it — the same
read-only-for-non-hosts shape the existing host playback controls use.

Both renderings share alphaTab's native metronome and count-in
(`metronomeVolume`, `countInVolume` — both off by default; count-in is
toggled via `Session.countInEnabled`, the click via the personal
client-local audible-metronome preference above), so the audio is identical
whether or not the participant's alphaTab instance has a visible staff.
Host controls start/pause/resume/seek via the persistent bar's icon-only
tape-recorder-style transport controls (play/pause/square — see above); a
count-in countdown can precede playback start. The host's view exposes
seek when paused or stopped (in the Lobby, before Start): by clicking
the tab, by clicking or tapping the position strip (below), or with the
arrow keys. Participants' views don't. During a pick from the tab
(Settings › Playback) a click on the tab picks a bar instead of seeking,
and the strip and arrows don't seek (Position strip and Arrow keys,
below). While stopped, every participant's cursor parks at the host's chosen position (Default start point, above).

**Arrow keys** (`progress-strip-times-and-seek`, user 2026-11-30;
`client/src/ui/arrow-seek.ts`, `client/src/playback/arrow-seek-target.ts`).
For the host, while paused or stopped, Left and Right step by bar, in
playback order (a repeated bar is stepped through once per pass):

- **Left**, mid-bar: to the start of the current bar. Already at a bar's
  start: to the start of the previous bar. At the start: wraps to the
  start of the last bar.
- **Right**: to the start of the next bar. At the last bar: wraps back to
  the start.
- **The markers are the ends.** "The start" is the start marker's bar when
  one is set, otherwise bar 1; "the last bar" is the bar the early-stop
  point falls in (the bar before it, when it falls exactly on a bar line),
  otherwise the song's last bar. The arrows never leave this region. From
  outside it (after a click there, or once a marker is cleared), Right
  goes to the start and Left to the last bar.
- **Shift+Left and Shift+Right** do the same, ignoring both markers.
- Alt, Ctrl and Meta with an arrow are left to the browser.
- Holding an arrow repeats: the cursor walks bar by bar and one `seek` goes
  out when the key is let go (the same 150ms debounce as clicks).
- The arrows work anywhere on the page, except where they already do
  something: text and number fields, sliders (but not the position strip,
  which follows these same rules), selects, lists, menus, radio groups, tab
  lists and the horizontal view's scrolling band keep their own behavior.
  They do nothing while a modal or the phone Menu page is open, or during a
  pick from the tab (pick-measure-from-tab). The desktop Menu panel is not
  modal, so the arrows still seek with it open.

The Menu control (Lobby View, above) remains in the persistent Bar here
too, so the View section's theme toggle stays reachable without stopping
playback — the app's theme control isn't gated to any one view. Leave
session (in the Menu) is likewise always reachable.

### Position strip

`progress-strip-times-and-seek` (user 2026-11-30;
`client/src/components/PlaybackStrip.svelte`). The strip pinned to the top
of the screen (`--strip-height`, brand.md Signature element) shows where the
song is, once this device has loaded a song: in the Lobby and in Playback
alike, so the stopped position and the markers show before Start. Before a
song is loaded (no part picked yet) it shows the readiness fill instead; the
Lobby status line keeps the "2/3 ready" count either way.

- **Labels**: the current time (`m:ss`) on a chip at the fill's leading
  edge, moving with it, and the whole song's length at the right edge. The
  start marker (a tick in the "live" color) and the early-stop point (a
  tick in the "riot" color), when set, are drawn at their positions with
  their times. Every time counts from the start of the song, never from a
  marker.
- **Times** follow the recording's clock in recording mode, so the strip
  matches what is heard; otherwise the synth's. 0:00 is the score's first
  beat and the length is the time at the song's last tick: in recording
  mode neither a lead-in before the first beat nor audio after the last
  bar is counted, so the length can be shorter than the recording file.
- **Collisions**: the current time and the hover preview always show; the
  length or a marker chip that either one overlaps is hidden while they
  overlap. Two marker chips that overlap show only the early stop's. A
  marker chip that still covers the length hides the length.
- **Seeking (host only, paused or stopped)**: hovering shows a ghost line at
  the nearest beat and a preview chip, "1:23 · bar 12 beat 3", adding
  "(pass 2)" only for a bar that plays more than once. A click or tap seeks
  there; a drag shows the preview and seeks on release. Touch has no hover,
  so there the preview shows only while a finger is down, and a touch the
  browser cancels seeks nowhere. A beat is the time
  signature's bottom note, as the beat widget counts (6/8 has six). The
  nearest beat is the nearest in time.
- **During a pick from the tab** (pick-measure-from-tab) the strip doesn't
  seek or preview: it is outside the tab, so a press on it only cancels the
  pick, like any press outside the tab. The next press seeks as usual.
- **Accessibility**: named "Song position". For the host it's a `slider`
  (focusable, value in seconds, spoken as "1:23 of 4:05, bar 12 beat 1"),
  marked disabled while playing so its role doesn't change mid-song; the
  arrow keys above work on it. For everyone else it's a `progressbar` with
  the same spoken value.
- Markers are display only here; they're set in Settings › Playback.

### Explicit Readiness & Start Negotiation

`explicit-participant-readiness` (datamodel.md `ReadinessStatus`,
infrastructure.md Start Negotiation):

- **The Bar's readiness indicator is the participant's own ready
  control.** While `loaded` (assets done, not yet confirmed) it shows a
  **clock icon** and clicking it declares "I'm ready" (`ready-set`);
  while `ready` it shows a **check/checkbox icon** and clicking it
  un-readies. Loading states render as today. Icon-only → accessible
  name required (the Bar's standing accessibility rule), reason text
  distinguishing the two states.
- **Participants list** rows show the same clock-vs-check distinction
  for each member's readiness badge (`loaded` vs `ready`), alongside the
  existing states.
- **Start negotiation modals** (only when the host starts with someone
  not ready): the **host** gets a confirmation modal — "N participants
  are not yet ready, start anyway?" with Start anyway / Cancel; each
  **not-ready participant** simultaneously gets "Host wants to start,
  are you ready?" with an "I'm ready" action (an ordinary `ready-set`),
  and their modal is **auto-dismissed** the moment the host answers
  either way (`host-start-resolved`). Neither modal blocks the Bar's
  other controls; both follow the existing modal idiom (dismissible,
  Esc closes = no action). If every not-ready participant readies up
  while the host's modal is still open, the negotiation auto-resolves
  (infrastructure.md's Start Negotiation) and playback starts
  immediately — the host's modal closes on its own as part of that
  transition rather than continuing to show a stale "0 participants are
  not yet ready" prompt (feedback-host-start-modal-stale-count-bc66 F001).

### Count-In & Metronome Beat Widget

A single-shape visual beat widget rendered in the persistent Bar
(`count-in-metronome-beat-widget`). One shape — not four separate
segments — whose fill color animates on every beat, alternating
direction each beat: primary→secondary on beats 1→2 and 3→4,
secondary→primary on 2→3 and 4→1. Two modes sharing the one widget:

- **Count-in mode**: during the pre-playback count-in it counts down to
  1, one step per click (4→1 for a full bar of 4/4), visible to **every
  participant**, gated on the host-broadcast `Session.countInEnabled` —
  the same visibility rule as the count-in audio click itself.
- **Playback mode**: during playback it counts up 1→4 and additionally
  shows the current measure, less prominently than the beat count.
  Personal/per-participant, gated on each participant's own **visual**
  metronome setting (`preferences.ts`'s `visualMetronome`)
  — matching that toggle's personal, this-device-only scope. The audible
  click is its own setting and doesn't affect the widget.

**Layout** (feedback beat-widget-layout F001/F002): the measure display
renders to the **left of** the beat count, as the measure number
**stacked above a small "MES" caption** — not "Measure 12" prose. The
measure slot's width is **reserved in both modes** (contents hidden
during count-in, shown during playback), so the beat count's horizontal
position is identical across the count-in→playback transition — the
countdown becomes the metronome without the beat number moving, the MES
stack simply appearing to its left.

The bar, the beat and the count come from the same bars and beats as the
position strip (Position strip, above; `bar-tick.ts`), so the two always
agree. A beat is the time signature's bottom note and a bar counts to its
top number (6/8 counts six eighth notes). A pickup bar's beats are numbered
from its end: a one-beat pickup in 4/4 shows beat 4, for one beat. A
repeated bar shows its written measure number on every pass.

The widget's count-in has one step for every click alphaTab plays, and
reaches 1 on the last click before the song (`beat-clock.ts`'s
`countInAt`, read off the same bars and beats). alphaTab clicks one full
bar and then the beats of the bar that come before the song's next click:

- from a bar's first beat, one full bar — 4→1 in 4/4, 3→1 in 3/4;
- from a pickup, a full bar and the beats the pickup leaves out — a
  one-beat pickup in 4/4 counts 7→1 (a pickup shorter than one beat has no
  click of its own, so it counts one full bar);
- from a start inside a bar (the Lobby cursor can put it there), a full
  bar and the bar's earlier beats — beat 3 of 4/4 counts 6→1 — and from
  between two beats one more step, for the beat the start is in. Inside a
  bar's last beat the next click is the next bar's first, so it is one bar
  of the next bar's beats.

The steps are as far apart as the clicks: one beat at the tempo in force
just before the start, which at the first beat of a bar that changes tempo
is still the old tempo (alphaTab hasn't reached the change yet).

Timing is driven by real beat boundaries — derived from
`api.tickPosition` and the tempo playing at that point — never a naive
fixed-interval timer, so the animation stays sample-accurate with the
actual audio click and doesn't drift across tempo changes. The tempo is
the one alphaTab plays that pass of the bar at (the tick cache's tempo
changes, carried on the bar map), so it is right on the second pass of a
repeat and in the bars after one, and a change inside a bar takes effect
where it is written; before the MIDI has loaded it is `tempo-lookup.ts`'s
`localTempoAtTick` over the written bars. Colors are a theme-appropriate primary/secondary token
pair from brand.md; the exact shape and the beat-count/measure-number
layout are left to implementation-time visual judgment.

## Small Screens

The app is a responsive web app, phone-first down to ~360px CSS width
(added 2026-07-04; before this, `client/index.html` had no
`<meta name="viewport">` at all, so phones rendered a ~980px virtual
layout scaled down to illegibility — that meta tag is the foundation
every rule below assumes):

- **The invariant: no horizontal scrolling, anywhere.** Vertical scroll
  inside a modal body is fine; horizontal scroll is never acceptable —
  in the document *or* inside any scrollable descendant (an
  `overflow-y: auto` modal body silently computes `overflow-x: auto`
  too, so document-level checks alone miss it). Enforced by
  `client/e2e/small-screen.spec.ts` + `helpers.ts`'s
  `expectNoHorizontalOverflow`, which also asserts the layout viewport
  is device width (<500px) — catching a dropped viewport meta. These
  tests must run under **mobile emulation** (`isMobile`), not just a
  narrow desktop window: desktop Chromium ignores the viewport meta
  entirely.
  One exception by design: the horizontal view's tab band (Playback View)
  holds a staff much wider than the screen. It is `overflow-x: hidden`
  and only the app scrolls it, so the user never scrolls sideways.
- **Layouts wrap rather than breakpoint.** Preference order: intrinsic
  fluidity (flex-wrap, `min()`, `max-width: 100%`) over `@media`
  queries. Control rows in the Menu's settings sections and `ListRow`'s
  trailing controls wrap. Two deliberate breakpoints at 640px: the
  Menu's phone/desktop layouts (Lobby View, The Menu), and the Bar's
  phone trim (below).
- **The Bar is one row from 360px up** (menu-consolidation,
  phone-playback-layout-fixes item 1). It holds only Song & part, Menu,
  the host's transport, the beat widget and Ready, so its controls never
  wrap (`flex-wrap: nowrap`); below 640px its padding and gaps tighten and
  its icon buttons trim to the icon plus a small pad. The Bar is
  `position: fixed`, so overflowing it clips *invisibly* (fixed elements
  don't contribute to document scroll size); the identity area takes what
  the controls leave instead. Inside it the song wraps under the join code
  and Lobby status, and the texts truncate with an ellipsis, except the
  join code, which never truncates (participants read it off the bar to
  invite others). Checked at 360 and 390px for a host in Playback with the
  beat widget showing (`client/src/ui/bar-layout.ct.spec.ts`).
- **Tab notation scales up on phones**: alphaTab `display.scale` 1.3
  below 500px viewport width (`client/src/tab/tab-scale.ts`), chosen so
  fret numbers are legible without pinch-zoom. `LayoutMode.Page`
  re-wraps bars to the container, so a larger scale means fewer bars
  per row, never horizontal overflow. Fixed at renderer creation — a
  deliberate non-adjustable default; revisit only if it proves wrong
  in live use.
- **The Menu** is a full page below 640px (Lobby View, The Menu); its
  body scrolls vertically.
- **alphaTab's own lyrics row stays readable**
  (phone-playback-layout-fixes item 3): the syllables a vocal track's
  GP file puts on its beats never draw on top of each other, at phone
  or desktop width. Each syllable reserves its width in the beat
  spacing (an alphaTab 1.9.0 patch, `patches/`), the lyric font
  doesn't take the phone zoom above (it stays alphaTab's 12 px on
  screen), and stacked lyric lines are 8 apart
  (`display.lyricLinesPaddingBetween`, alphaTab's default is 5).
- **Modals**: the shell clamps to viewport width (backdrop padding +
  `width: 100%`), caps height at the space above the Bar
  (the backdrop's bottom padding is the Bar's real height,
  `--bar-height-live`; the Bar stays on top and usable, e.g. to copy the
  join code), and scrolls vertically inside `.modal-body` (which may
  shrink: `min-height: 0`), so a long list's last row is always
  reachable (user, 2026-11-28). Content must genuinely fit the width — wrapping child
  rows, not `overflow-x` guards.
  The shell is a native `<dialog>` (audit B5, F005): opening moves focus
  into it, Esc closes it from anywhere inside, and closing returns focus
  to whatever opened it. It is shown with `show()`, not `showModal()`,
  because `showModal()` makes the rest of the page inert and draws over
  the Bar, which must stay usable; so there is no focus trap, and Tab can
  reach the Bar.

## States

- **Loading**: per part, loading now means alphaTab initializing and
  rendering the `.gp` file (or, for the lyrics part, initializing
  headless) plus loading the shared SoundFont asset for audio
  (infrastructure.md) — show a loading/readiness state per participant
  rather than blocking the whole lobby. The lyrics part still has a load
  step (headless alphaTab init, `.lrc` fetch); it's not exempt from
  loading just because it renders no staff. This load is triggered the
  moment a participant's part is known (song selected + part picked), in
  the Lobby — not on entering the Playback view — so the host can
  actually observe everyone reach `ready` before starting; the renderer/
  headless instance and its containers persist across the Lobby→Playback
  transition rather than being torn down and recreated.

  The Playback view additionally shows its own prominent, centered
  "Loading tab…"/"Loading lyrics…" banner — distinct from the small
  per-participant `ReadinessBadge` in the persistent Bar (easy to miss
  once a participant is already on this view with nothing rendering).
  This clears once the tab/lyrics have actually finished rendering, not
  merely once the score has parsed — a real render can silently no-op if
  it happens to occur while the tab container is momentarily hidden (a
  narrow client-side timing window), so "loaded" and "actually visible"
  are tracked as two separate conditions internally; the banner is keyed
  off the latter; it's never a silent, indefinite stall.
- **Empty**: no song selected yet — the song/part modal auto-opens
  showing the catalog picker only; the part picker within it appears
  once `Session.selectedSong` is set.
- **Error**: join-by-code failure (invalid/expired code), part-not-found,
  wrong catalogue activation key (`catalog-activation-key-access` —
  indistinguishable, by design, from any other reason a `catalogue-unlock`
  might be declined, infrastructure.md), not-host action attempts,
  host-delegation/decline targeting a
  participant who's no longer connected or no longer valid (a race
  between clicking a Host Transfer control and that participant's state
  changing), and requesting host while a request is already pending —
  surfaced as toasts, not blocking modals.
- **Session toasts** (menu-consolidation, user 2026-11-28: "I think
  toasts when lobby status or settings change would be nice in
  addition"; `client/src/session/session-toasts.ts`). Besides the Lobby status
  line, short toasts (3s) tell you what *other people* changed. Built by
  diffing consecutive `session-state` snapshots in the store, so no new
  wire message:
  - **Lobby status**, in the Lobby only: someone readies or un-readies
    ("Bob is ready", "Bob is no longer ready"); everyone's ready
    ("Everyone's ready"); someone joins or leaves ("Erin joined", "Erin
    left"; in Lobby and Playback both); the host picks a song ("Host
    picked Creep", for non-hosts).
  - **Shared settings** the host changed, shown to everyone but the host:
    start marker, early stop ("Host set the early stop to bar 32", or
    "Host set an early stop point" when the song isn't loaded here, so
    bars can't be counted), lobby cursor, Spotlight, "Everyone follows
    me" for bars per row (turned on, "Everyone now follows the host's bars
    per row (4)"; the followed value changed; turned off), count-in (now in
    Settings › Playback) and audio source. A host change that turns
    "Everyone follows me" off by itself gets no toast.
  - **Never your own change**: your own ready, join or leave, and the
    host's own settings and song pick, get no toast; you can see the
    result. Personal settings never toast.
  - **No spam**: each kind has a key, and a new toast of the same kind
    replaces the old one in place instead of stacking (`toastStore.push`'s
    `key` option). A burst of readiness changes within 2s becomes one
    count ("3 of 4 ready"). Side effects of a song pick (every part
    cleared, a start marker from the song's default) and of Start or Stop
    (the lobby cursor and Spotlight reset) get no toasts of their own.
    The first snapshot after a join or reconnect toasts nothing.
  - **Placement and accessibility**: toasts sit bottom-left above the Bar
    (they used to be bottom-right), so they stay visible beside the
    desktop Menu panel; the phone Menu page covers them. The toast stack
    is an `aria-live="polite"` `status` region, so each new or replaced
    toast is announced once without interrupting.
- **Picking a measure** (Settings › Playback, "Pick from the tab"): the
  Menu is hidden and the pick banner shows until the pick ends. A click on
  a bar ends it with that bar. Escape (which then doesn't also close the
  Menu), the banner's Cancel, a click outside the tab (the Bar, the page
  margins), closing the Menu, the system back gesture, and an engine
  rebuild (a song, audio source or view change, or a switch to or from the
  Lyrics part) cancel it, leaving the input as it was. On a phone, back
  during a pick cancels it and returns to the Menu's section list; it
  doesn't close the Menu, and focus goes to that section's button in the
  list. After Escape or the banner's Cancel, focus goes back to the pick
  button; a click outside the tab leaves focus where that click put it. A
  click inside the tab that hits no bar
  (between rows) is ignored, and the pick keeps waiting. A switch between
  instrument parts re-renders the same engine, so a pick carries on with
  the new part's tab. In phone portrait with the horizontal view, the
  banner sits above the "Turn your phone sideways" prompt, so Cancel stays
  reachable.
- **Removed from session**: the host removed this participant (Participants
  tab, above) via `host-remove-participant`. The removed participant's own
  client detects it from the ordinary `session-state` broadcast it still
  receives (its socket is still attached; it just no longer finds itself
  in `Session.participants`) rather than a dedicated message — consistent
  with Principle I. It shows a toast ("You were removed from the session
  by the host"), resets to the Landing view, and clears its persisted
  session identity so a later refresh doesn't try to rejoin the session it
  was just removed from (infrastructure.md). This client's own reconnect
  loop is also stopped — it does not silently reattach to the same
  session.
- **Stale session**: a stored session identity that no longer exists on
  the server (e.g. the server restarted and forgot it, or the session
  ended) — the bootstrap create/join handshake comes back as an *Error*
  ("Session … not found") while this client has not yet established a
  session. Rather than rejoining the dead session every reconnect interval
  (~2s) forever, the client clears the persisted session identity and stops
  its own reconnect loop (same terminal-socket shape as *Removed from
  session*). The stale toast is still shown so the user sees why. Stopping
  the loop is what keeps a stale session from repeatedly resetting the
  HTTP/2-coalesced connection and aborting in-flight requests — the
  confirmed aborter behind the broken sign-out and the spurious "Connection
  lost" flash (feedback F002).
- **Connection lost**: the server is unreachable — either the WS never
  connects at all (server down at load) or an established connection
  drops. Distinct from the Error state above: this isn't a per-action
  failure, it's total server unreachability, so it's a persistent,
  non-dismissing banner fixed to the top of the viewport
  (`ConnectionBanner.svelte`), not a toast. Shown on every view,
  including Landing, since the bug this covers reproduces there
  specifically. Clears on its own once the connection recovers
  (infrastructure.md's reconnect-with-retry) — no user action needed.

Color, typography, tone, and motion are owned by `brand.md`, not this
artifact.
