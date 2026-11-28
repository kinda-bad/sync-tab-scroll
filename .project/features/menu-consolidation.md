---
slug: menu-consolidation
status: implemented
logged: 2026-11-28
plan: null      # built directly 2026-11-28 on feat/menu-consolidation, no plan file
---

Fewer buttons in the Bar (user, 2026-11-28: "i wanna try to have fewer
buttons in the main menu overlay"). Today the Bar holds Song & part, the
lyrics toggle, Settings, Help & About, Play/Pause, Stop, Leave session and
Ready, and at phone width it wraps onto two or three rows
(`phone-playback-layout-fixes`).

Direction (user's idea, refined in discussion, 2026-11-28):

1. **Drop the lyrics toggle from the Bar.** Showing or hiding the lyrics
   becomes a setting in Settings › Lyrics, next to position and scrolling.
2. **One Menu button for Settings and Help & About**, plus Leave session
   (rarely used and better not tapped by accident). **Song & part stays its
   own button**: it's the main Lobby action, it auto-opens when you need to
   pick something, and the host uses it for every song change. The user's
   first thought was to fold Song & part in as well; it was kept separate to
   avoid adding a tap to the most common action. Bar after:
   Song & part · Menu · transport · Ready.
3. **One level of navigation, not two rows of tabs.** The user's first thought
   was two levels of tabs (sections on top, each menu's tabs below). At
   360–390 px two tab rows are cramped and confusing, so instead:
   - phone: a list of sections (People, Playback, View, Lyrics, Audio, Help,
     About); tap one to open its page, with a back arrow;
   - desktop: the same list as a sidebar, with the section's content beside it.
4. **Full page on phones, side panel on desktop.** Phones get a full-screen
   view instead of a modal, and the system back gesture closes it (or goes
   back to the list) through browser history. On desktop, a side panel that
   leaves the tab visible, since many settings are tuned by watching the
   result (lyrics size, position and scrolling, theme, bars per row), and
   during playback you'd still see where the song is.

**Decisions (user, 2026-11-28):**
- **Song & part stays its own button.** The Bar becomes: Song & part · Menu ·
  transport · Ready.
- **The Lobby info becomes a short status line in the Bar**, beside the join
  code, always visible in the Lobby. The "Lobby" heading above the tab goes
  (`feedback-lobby-info-placement-8e47` F001/F002).
- **Desktop: a side panel** that leaves the tab visible. **Phones: a full
  page**, a list of sections (People, Playback, View, Lyrics, Audio, Help,
  About); tap one to open its page, with a back arrow. On desktop the same
  list is a sidebar beside the content.
- **The system back gesture** closes the page or goes back to the list,
  through browser history.
- **The lyrics toggle leaves the Bar** and becomes a setting in Settings ›
  Lyrics. It stays personal, as it is today.
- **Leave session moves into the Menu.**
- **Toasts too** (added later the same day): "I think toasts when lobby status
  or settings change would be nice in addition".

**Settled while building (guesses, each with its alternative):**
- Phone/desktop breakpoint: **640px** (`layout-breakpoint.ts`), the narrowest
  width where a ~38rem panel leaves some tab beside it. Alternative: the 500px
  phone threshold `tab-scale.ts` already uses.
- **People stays the default section** on desktop; the phone Menu opens on the
  list with no section current. Alternative: remember the last section.
- **Accessibility**: the Menu is a `dialog` named "Menu"; on phones
  `aria-modal` with a focus trap, on desktop non-modal (the Bar's transport and
  the tab stay usable). The section list is a `nav` "Menu sections" with
  `aria-current="page"` on the desktop's current section. Opening focuses the
  first (phone) or current (desktop) section; a phone section page focuses its
  heading; "Back to menu" returns focus to that section's list item; Esc closes
  from anywhere; closing returns focus to the Menu button (`aria-expanded`,
  `aria-controls`). Alternative: a modal desktop panel with a trap, which would
  block the transport.
- **Desktop sidebar switches add no history**; only opening (and, on phones, a
  section page) does. Alternative: one entry per section visited.
- **The disabled-lyrics hint**: the old toggle's accessible-name reasons become
  the hint under the disabled "Lyrics: Off/On" setting, as sentences.
- **The lyrics setting is now persisted** (`sync-tab-scroll:lyrics-visible`,
  default on). There was no stored preference before: the Bar toggle lived in
  the engine and reset to shown on every new engine. As a setting it persists
  like the other lyrics preferences. Alternative: keep it per-engine.
- **The account menu moved into the Menu** too (foot of the list, with Leave
  session): its signed-in name and text actions don't fit a 360px Bar.
  Alternative: an icon-only account button in the Bar.
- **The Help & About modal's Info tab folds into About** (the Menu lists only
  Help and About).
- **The desktop Menu stays open through Start**, so the tab can be watched;
  Song & part or a start-negotiation modal close it.
- **Toasts**: readiness, everyone-ready, joins and leaves, the host's song pick,
  and the host's shared settings (start marker, early stop, lobby cursor,
  Spotlight, bars per row for everyone, count-in, audio source), never for your
  own change; same-kind toasts replace each other, readiness bursts within 2s
  coalesce into a count, 3s each; readiness and song toasts only in the Lobby,
  joins and leaves in Playback too. Toasts moved to bottom-left so the desktop
  panel doesn't cover them. Alternative: toasts only when the Menu is closed.

Built as specified in ui.md (Lobby View: Lobby status line, The Menu; Settings ›
Lyrics: Show lyrics; Small Screens; States: Session toasts). Section names and
order are as listed above.

To decide (original list, kept for the record):
- Whether the user still wants Song & part inside the Menu after all.
- Exact section names and order; whether People stays the default section.
- The breakpoint between the phone and desktop layouts.
- Whether the lyrics on/off setting stays personal (it is today).
- Where the Lobby info goes (`feedback-lobby-info-placement-8e47`): a status
  line in the Bar is one option and would compete for the space freed here.
- Accessibility: the panel's focus handling and labels, and how a screen
  reader announces the section list and back navigation.

Resolves most of `phone-playback-layout-fixes` item 1 (the overflowing Bar).
Related: `settings-menu-reorganization` (the current five Settings tabs) and
the Settings feedback in `feedback-settings-playback-and-view-tabs-5d21`.
