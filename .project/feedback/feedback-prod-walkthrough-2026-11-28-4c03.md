---
status: planned      # done directly (#67–#70), no plan file
created: 2026-11-28
plan: null
---

# Feedback

From a walk-through of the deployed app (sts.ty-pe.com, main at c8006d1, after
#60 to #65 merged) on 2026-11-28. A host and two other participants were
played from separate Chrome tabs, plus two 390 px frames for phone width.
Playback, audio and sign-in were not exercised. No console errors were seen.

## Bugs
- [x] F001 **Names with an apostrophe or "&" are refused.** "Dan O'Brien" and
  "Tom & Jerry" both get "Name is invalid" on the Landing view. The client
  (`client/src/input-validation.ts`) and the server
  (`server/src/input-validation.ts`) both reject any of `< > & " '` in a display
  name. Accented letters and emoji are accepted. Names are rendered as text,
  not markup, so `'` and `&` at least look safe to allow; confirm every place a
  name is shown (Svelte text, toasts, any `innerHTML`) before relaxing the rule,
  and keep it identical on both sides. The error also never says what is wrong:
  over 64 characters and a refused character both read "Name is invalid", and
  the input has no `maxlength`. Say which rule failed. [artifacts: infrastructure, ui]
  Done (branch fix/display-name-characters): `'` and `&` allowed; the message
  says which rule failed.
- [x] F002 **The top of the tab is cut off when the page loads.** On a fresh load
  or a reload into a session, the window starts scrolled about 130 px down
  (`scrollY` 127 to 132 seen at 1194 px and at 390 px wide), so the top of bar 1
  and its section label are hidden while the playhead sits on bar 1. Switching
  parts keeps the old scroll position the same way. Joining as a new participant
  started at the top correctly. Suspect the cursor follow
  (`client/src/playback-engine.ts`, `scrollIntoView({ block: 'center' })`) or
  scroll restoration running before alphaTab's layout settles. Bar 1's row should
  be fully visible whenever the playhead is on it. [artifacts: ui]
  Done (branch fix/scroll-to-row-top): the cause was alphaTab's row scroll
  landing exactly on the row's bounds with the label drawn above them; a custom
  scroll handler leaves 24 px of headroom.

## UX
- [x] F003 **Two participants can show the same name.** With an automatic
  "Bill II" in the session, a second person typing "Bill II" is let in, and People
  lists two identical "Bill II" rows. Typed duplicates were always possible, but
  default names make them likelier. Options: give a typed duplicate the next
  numeral too (so it becomes "Bill III"), or show some other way to tell them
  apart. [artifacts: ui, datamodel]
  Decided (user, 2026-11-28): "Don't allow duplicate names. If the name
  already ends with a Roman numeral, increment it. Otherwise, append II".
  Done in #67 (feat/unique-display-names).
- [x] F004 **The ready count includes people who have dropped off.** The Bar's
  "N/M ready" (`client/src/lobby-status.ts`), the readiness fill in
  `App.svelte`, and the "N of M ready" / "Everyone's ready" toasts
  (`client/src/session-toasts.ts`) all count every participant, offline ones
  included. "All ready" can't show until the host removes them. Decide whether
  offline participants count, and keep all three places in step. [artifacts: ui]
  Done (branch fix/walkthrough-ux): only connected participants count, in all
  three places (`lobby-status.ts` `readyCount`).
- [x] F005 **Remove has no confirmation or undo.** One tap on Remove in Menu ›
  People drops a participant at once. At phone width Remove sits beside Make host.
  Consider a confirm step (an in-app one, not `window.confirm`) or an undo toast.
  [artifacts: ui]
  Done (branch fix/walkthrough-ux): an in-row "Confirm remove" / "Cancel" that
  times out after five seconds. Undo was set aside: the server forgets a
  removed participant at once, so it would need server support.
- [x] F006 **"Lyrics: on" shows when there are no in-tab lyrics.** For a song with
  only a lyric sheet (Supermassive Black Hole), Menu › Lyrics shows the explanation
  "This song has no in-tab lyrics…", but also a dimmed "Lyrics: on" and font size,
  position, scrolling and marker controls that do nothing. Show the toggle as off or
  unavailable, and hide or disable the controls under it. [artifacts: ui]
  Done (branch fix/walkthrough-ux): reads "Lyrics: Off" while there's no
  ticker, and the ticker settings are disabled when the song or part can't
  show one (they stay usable before a part is picked).
- [x] F007 **The Song & Part dialog jumps while searching.** The dialog stays
  vertically centered, so it moves as the result list shrinks under the typing
  cursor. Anchor it to the top (or fix its height) while the catalog is shown.
  The search box also isn't focused when Change song opens the catalog; focus it
  on desktop at least. [artifacts: ui]
  Done (branch fix/walkthrough-ux): pinned to the top while the catalog shows;
  the search box takes focus with a mouse or trackpad, not on touch.
- [x] F008 **The Bar reads "Join code:BAVL".** There's no space between the label
  and the code. [artifacts: ui]
  Done (branch fix/walkthrough-ux): the trailing space inside the label's
  `<span>` didn't render; it's now an explicit `{' '}`.

## Seen working (no action)
- A blank or spaces-only name becomes "Bill"; a second blank one becomes
  "Bill II". A lowercase join code is accepted.
- Catalog search ignores case and surrounding spaces, and shows "No songs match".
- The Menu works at phone width; long names are cut off with an ellipsis.
- A second tab in the same browser rejoins as the same participant, and both
  tabs stay live and in step. Noted only as a known quirk.
- Leave session returns to Landing and clears the saved session.

## Closed 2026-11-30

Every item above was fixed and merged in #67–#70, so this file is closed
without a plan file of its own. Small leftover, still open:

- Name errors on the Landing view (F001) appear only on blur, and the input
  still has no `maxlength`.

User decision still open:

- **Undo for Remove** (F005): set aside because the server forgets a
  removed participant at once, so undo needs server support.
