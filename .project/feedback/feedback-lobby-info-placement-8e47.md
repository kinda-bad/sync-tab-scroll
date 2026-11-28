---
status: planned      # done directly 2026-11-28 (menu-consolidation), no plan file
created: 2026-11-28
plan: null
---

# Feedback

## Bugs
- [x] F001 **With the lyrics strip at the top, the Lobby info is never visible.**
  The Lobby view (`client/src/views/Lobby.svelte`: a "Lobby" heading plus one
  state hint, e.g. "2 of 3 ready — waiting for host to start") renders in
  `.app-content`, above `.engine-containers`. The top-position strip is fixed
  to the top of the viewport and its reserved space is inside
  `.engine-containers` (`lyrics-overlay.ts` applyReserve), so the Lobby block
  sits behind the strip, above the space reserved for it (user, 2026-11-28).
  [artifacts: ui]
  Done 2026-11-28 via F002: the status lives in the Bar, which the strip
  never covers.

## Reconsidered
- [x] F002 **Rethink the Lobby info as a whole** (user, 2026-11-28: "i think we
  should reconsider the lobby info completely, i dont think it makes sense
  where it is now"). Today it's a page heading and a hint above the tab,
  which scrolls away, is hidden by a top lyrics strip (F001), and repeats
  what the hazard strip's readiness fill and the participant badges already
  show. Options to weigh at plan time:
  - fold the hint into the Bar (e.g. beside the join code) or the hazard
    strip, as a short status line;
  - show it as a toast or banner only when it changes;
  - drop the "Lobby" heading and keep only the actionable hints ("Pick a
    song…", "Select your part…"), which the auto-opened Song & part modal
    may already cover.
  Fixing F002 likely resolves F001. [artifacts: ui]
  Done 2026-11-28 (menu-consolidation): user chose the first option. A short
  status line beside the join code, always visible in the Lobby ("Pick a
  song", "Waiting for a song", "Pick your part", "2/3 ready", "All ready";
  `client/src/lobby-status.ts`); the "Lobby" heading and hint are gone. Toasts
  for other people's changes added on top (ui.md States, Session toasts).
