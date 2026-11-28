---
slug: menu-consolidation
status: backlogged
logged: 2026-11-28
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

To decide:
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
