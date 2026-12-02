---
name: brand
status: stable
last_updated: 2026-12-02
---

# Brand & Theming

## Overview

Visual identity and "vibe" of the app: color, typography, tone, motion.
Split out from `ui.md` so that artifact stays focused on views, layout,
and interaction states (the code-shaped concerns), while this one owns
look-and-feel decisions a designer would make. `ui.md` references this
artifact rather than restating color/type choices inline.

The app's identity is **punk rock**: DIY, torn-paper/hazard-tape
physicality, stark and disciplined rather than a glossy multi-neon
cyberpunk look. (Superseded 2026-07-02 — see UI Chrome Redesign below;
the original "dark, neon-accented, glitch-titled" framing undersold
the direction and is kept below only where it still applies, to Tab
Notation specifically.)

**Reworked 2026-07-06 — "riot"**: the UI Chrome palette below was pushed
louder and wilder, drawing on Yeah Yeah Yeahs album/gig-poster art
(*Fever to Tell*'s scrawled collage-red, gig-poster bone-ribcage-on-black
with magenta blood-splatter) and Nirvana's *In Utero* (cracked, yellowed
parchment; deep blood-red serif type) — still the same punk-rock
identity and the same five semantic roles, just hotter values and a
grittier light-mode metaphor. This is a value-level rework of the
existing theme, not a new theme alongside it — see Themes below for how
it now coexists with the new **cyberpunk** theme as a second, fully
distinct option.

**Revised again 2026-07-06 (second pass)**: the first rework's values read
as too close to each other and too muted — real punk needs harder
contrast, not just warmer near-blacks. Pushed further (below): `--bg` to
true black in dark mode and near-white (not parchment-tan) in light mode,
`--riot`/`--hazard` to fully saturated blood-red and safety-yellow. This
pass also makes the torn-paper/hazard-tape motifs (Signature element,
below) and their tape-peel motion **exclusive to `riot`** — previously
these were shared geometry that `cyberpunk` merely recolored, which read
as two palettes on one shape rather than two distinct identities.
`cyberpunk` gets its own signature devices instead (see Themes below):
analog/physical (paper, tape) vs. digital/glitch (circuit, LED,
corruption) are now opposed on purpose.

## UI Chrome Redesign (2026-07-02)

A deliberate departure from the prior app (`sync-scroll`), which this
project drew initial inspiration from: `sync-scroll`'s UI runs a full
neon rainbow (pink + blue + green + yellow + red all live at once)
through its chrome, which reads closer to a video-game HUD than punk.
This app narrows that: the **full neon set is reserved for Tab
Notation only** (below — untouched, still locked), where it's
functional (differentiating instrument voices). The UI chrome itself —
the persistent Bar, buttons, cards, forms — runs a stark, disciplined
palette of five semantic roles, deliberately not a rainbow:

| Token | Role |
|---|---|
| `--bg` | base canvas |
| `--surface` | card/panel background |
| `--bar-surface` | the persistent Bar's own background — distinct from `--surface` so the Bar reads as its own layer against the cards/panels behind it, not camouflaged into them |
| `--ink` / `--ink-dim` | primary / secondary text |
| `--riot` | the one loud accent — CTAs, cursor, "live"/active state |
| `--hazard` | caution/pending accent — readiness fill, tape texture |
| `--live` / `--live-dim` | what's happening right now — playback cursor, current-bar highlight, playhead; defaults to `--riot`/`--riot-dim` (added 2026-11-27 for Mono, below) |
| `--focus` | keyboard focus ring and focused-field border; defaults to `--riot` |

`--live` and `--focus` (plus three small knobs: `--primary-hover-bg`/
`--primary-hover-filter` for the primary button's hover,
`--gap-dot-active` for the lit lyric-gap countdown dot, and
`--cursor-beat-opacity`) are defined once in `tokens.css`'s plain `:root`
block, pointing at each theme's existing roles, so `riot` and `cyberpunk`
render exactly as before. They exist so a theme can separate "now" from
"primary": `mono` does, keeping `--riot` plain ink and putting its one
accent in `--live`/`--focus` only.

These are **semantic role names, not theme-specific** (no `--void` vs.
`--paper` split) so that components never branch on which theme is
active — only the values behind each name change per
`[data-theme='...']` block (`client/src/styles/tokens.css`). This is
also what makes the palette extensible: **Themes** below documents how
this now supports three fully distinct themes (`riot`, `cyberpunk`, `mono`), each
with its own dark/light pair — a new theme is a new pair of
`[data-theme='...']` blocks plus a new toolbar entry in
`.storybook/preview.ts`'s `withThemeByDataAttribute` config — nothing
else changes, no component touches theme-specific logic.

**Dark mode** — a void/stage concept, pushed to true high-contrast punk
voltage in the second 2026-07-06 pass: true-black base (not a warm
near-black) so the accents have real void to scream against, a fully
saturated blood-red-pink `--riot` and true safety-yellow `--hazard`
(both maximum saturation, not muted marigold/magenta):

| Token | Value |
|---|---|
| `--bg` | `#000000` |
| `--surface` | `#120a0d` |
| `--bar-surface` | `#1f0a12` |
| `--ink` | `#fff4e0` |
| `--riot` | `#ff0033` |
| `--hazard` | `#ffe600` |

**Light mode** — its own pass, not a mechanical inversion. First reworked
into a decayed-parchment concept, then revised again: don't be afraid of
white — a stark, near-white photocopied-flyer/zine paper (not a
clinical AI-default cream, and not the parchment-tan of the first
rework either) gives sharper contrast for the ink and accent to work
against, closer to a xeroxed punk show flyer than aged parchment:

| Token | Value |
|---|---|
| `--bg` | `#fafaf5` |
| `--surface` | `#efece2` |
| `--bar-surface` | `#e2ddc9` |
| `--ink` | `#0d0704` |
| `--riot` | `#ff0033` |
| `--hazard` | `#c77700` |

`--riot` is the same fully-saturated value as dark mode here — the
near-white background supports full saturation without the accent
reading murky, so there's no need to deepen it the way the first
rework's parchment background required.

### Signature element: the persistent Bar

One persistent bar, pinned to the **bottom** of the viewport, present
in the Lobby and Playback views both — never a separate top header +
bottom transport-bar split (`sync-scroll`'s pattern, explicitly
rejected: it reads as two different UIs stitched together). Bottom
placement matches transport-control muscle memory (players, DAWs) and
reads like the lip of a stage. Landing has no bar — its own full-screen
moment. The bar's own physical treatment (edge silhouette, progress-fill
device, and motion) is now **theme-scoped** — see below for `riot`'s
torn-paper/hazard-tape identity and Themes' Cyberpunk section for its
own distinct glitch-cut/LED-marquee identity.

**`riot`'s bar** — torn paper and hazard tape, per the album-art
inspiration above:

The bar's top edge is a torn/ripped-paper silhouette (`clip-path`
polygon, no image assets — `.torn-edge`, `client/src/styles/motifs.css`),
gated to `riot` (`[data-theme='dark'], [data-theme='light']`) — no
longer a shared shape other themes merely recolor.

The readiness/progress fill — a diagonal hazard-tape stripe
(`.hazard-stripes`), also `riot`-scoped — rather than a smooth gradient
is **not** part of the bar itself. It renders as its own independently
`position: fixed` strip pinned to the **top** of the viewport (mounted in
its own `.hazard-wrap` by `Bar.svelte`, `top: 0`), decoupled from the
bottom-pinned nav bar (`.bar-wrap`, `bottom: 0`) so it's never sandwiched
between the nav bar and the main content. The strip has two jobs, each
its own component (below): aggregate readiness before this device has
loaded a song, and song position after. The full-lyrics sheet's own
gap-timing drain bar (Lyrics Gap Indicator below) is a separate element,
not a third job of this one. The combined effect — a torn strip of
caution tape stuck across the top of the screen, with the bottom-pinned nav bar
as its own separate torn-edge element — is `riot`'s single most
recognizable, unmistakable pairing.

**Two components, one fill (`progress-strip-times-and-seek`, 2026-11-30).**
The top strip's two jobs are two components that share the fill
classes (`.hazard-stripes led-marquee plain-fill`, `--hazard-fill`), so
every theme's device below is the same in both: `PlaybackStrip.svelte`
shows song position once this device has loaded a song (Lobby and
Playback alike, ui.md Position strip), and `HazardBar.svelte` shows
aggregate readiness (`Bar.svelte`'s `progress` prop) before that. `Bar.svelte`
mounts one or the other in `.hazard-wrap`. The strip is `--strip-height`
tall (`1.25rem`, tokens.css), the one value everything that sits under it
(the page's top padding, the top lyrics ticker, the Menu side panel, the
horizontal view's bands, the pick banner) reads. Its labels are monospace `--text-2xs` chips with a solid `--surface`
background, `--ink` text and a `--border` edge, rather than text blended
over the stripes, so they read the same on riot's tape, cyberpunk's
marquee and mono's flat fill. Marker ticks are 2px lines: the start
marker in `--live`, the early-stop point in `--riot`, each with a 1px
`--surface` outline so it stays visible over a fill of its own color
(mono's fill is `--live`).

### Motion: diverges by theme, not just palette

`riot`'s signature motion is **tape-peel** (`.signature-tape`) in
**both** modes now — a small torn-tape corner on the bar's edge that
lifts slightly on hover/focus. Previously dark mode used a
glitch/chromatic-aberration fringe instead (recolored from
`sync-scroll`'s literal pink/cyan channel split to `--riot`/`--hazard`);
that motion has moved to `cyberpunk` exclusively (see Themes below),
since `riot`'s identity is entirely physical/tactile — paper, tape,
peeling — and a screen-distortion effect didn't fit that world. `riot`
never uses glitch, in either mode, now.

Respects `prefers-reduced-motion`.

## Themes

Three fully distinct themes, each with its own dark/light pair — orthogonal
controls (per `ui.md`'s View tab): a **theme** dropdown listing every
theme (`riot` / `cyberpunk` / `mono`) and the existing light/dark toggle, combining into six flat
`data-theme` values: `dark`, `light` (theme `riot`, the default — see UI
Chrome Redesign above for its palette), `cyberpunk-dark`,
`cyberpunk-light`, `mono-dark`, `mono-light`. `riot` keeps the `dark`/`light` values rather than
being renamed to `riot-dark`/`riot-light`, since it's a rework of the
original default theme in place, not a new theme added alongside it.

### Cyberpunk

Direct harvest of the predecessor project's (`sync-scroll`) full-neon
chrome palette — the very look this app's UI Chrome Redesign (above)
deliberately narrowed *away* from for its own default theme. `cyberpunk`
is where that multi-neon "video-game HUD" identity gets to exist as its
own selectable option instead.

**`cyberpunk-dark`** — harvested directly from `sync-scroll/client/src/
styles/main.css`'s `--color-void`/`--color-panel`/`--color-rail`/
`--color-neon-pink`/`--color-neon-blue`:

| Token | Value |
|---|---|
| `--bg` | `#08080c` |
| `--surface` | `#111118` |
| `--bar-surface` | `#1c1c26` |
| `--ink` | `#e8f6ff` |
| `--riot` | `#ff2d78` |
| `--hazard` | `#00cfff` |

Because `--riot` and `--hazard` are a genuine pink/cyan pair (not two
shades of the same warm accent, as in `riot`), `cyberpunk`'s glitch
motion (below) renders as a **literal** pink/cyan chromatic-aberration
split, the same effect `sync-scroll` used.

**Signature devices — digital/glitch, opposed to `riot`'s analog/
physical identity on purpose (second 2026-07-06 revision):**

- **Bar edge**: a jagged, stepped **glitch-cut** silhouette
  (`.glitch-cut-edge`) instead of `riot`'s torn-paper curve — a
  `clip-path` polygon of sharp right-angle notches (a corrupted-signal
  read: hard digital steps, not an organic tear). `cyberpunk`-scoped
  (`[data-theme='cyberpunk-dark'], [data-theme='cyberpunk-light']`),
  replacing `.torn-edge` for this theme entirely — no shared edge shape
  with `riot` anymore.
- **Progress/readiness fill**: a segmented **LED marquee** bar
  (`.led-marquee`) instead of `riot`'s diagonal hazard-tape stripe —
  blocky rectangular segments with small gaps between them, hard edges,
  a subtle glow (`box-shadow`) on lit segments, filling in discrete
  quantized steps rather than a smooth gradient or diagonal texture.
  Same two components and jobs as `riot`'s version (`HazardBar.svelte`
  for readiness, `PlaybackStrip.svelte` for song position) — only
  the rendered device changes per theme, per this artifact's existing
  "components don't branch on theme, only values/classes do" rule (the
  component picks the class from `data-theme`, same mechanism
  `.signature-glitch`/`.signature-tape` already used).
- **Motion**: the glitch/chromatic-aberration fringe (`.signature-glitch`)
  plus the CRT scanline (below), in **both** modes — `cyberpunk`'s whole
  identity is digital, so there's no light-mode exception the way `riot`
  has one signature motion (tape-peel) shared across both of its modes.
  Symmetric with `riot`: each theme has exactly one signature motion,
  used in both its modes, and the two themes never share one.
- **Type flourish**: a subtle RGB-split text-shadow duplicate
  (`.glitch-text`, red/cyan channel offset) on hero/title type
  (`--font-display` moments — logotype, big state words) only under this
  theme — no new font, just a cheap layered `text-shadow` reinforcing the
  glitch identity where type is most prominent. `riot` has no equivalent;
  its type stays clean/undistorted, consistent with its physical (not
  screen-based) identity.

**`cyberpunk-light`** — fresh design pass, no `sync-scroll` equivalent to
harvest (it never shipped light mode); a "holographic display" concept,
lower confidence than the dark pass above, same caveat this artifact
already applies to any non-harvested palette:

| Token | Value |
|---|---|
| `--bg` | `#eef3f7` |
| `--surface` | `#dbe7ee` |
| `--bar-surface` | `#c3d6e0` |
| `--ink` | `#0c1420` |
| `--riot` | `#d6006b` |
| `--hazard` | `#0090b8` |

Additionally adds `sync-scroll`'s CRT scanline overlay (a `body::after`
repeating-linear-gradient texture), gated the same way, alongside the
glitch fringe — both run in both `cyberpunk` modes, per the Motion
bullet above.

### Mono

Added 2026-11-27. "No nonsense black and white, with one lightly used
accent color." Where `riot` is physical and `cyberpunk` is digital, `mono`
is the absence of a device: black, white and untinted grays, and one
signal green that appears only for **what's happening right now**.

**Where the accent goes, and nowhere else.** `--live`/`--focus` carry the
green; `--riot` is plain ink and `--hazard` a mid gray, so every component
that reads the "primary" or "caution" roles comes out black, white or
gray without knowing which theme is on.

- Green: the playback cursor (`.at-cursor-beat`, full strength) and the
  current-bar highlight (`.at-cursor-bar`, `--live-dim`); the horizontal
  view's playhead; the currently sung syllable and lyric line
  (`--lyric-active`); the progress/readiness fill; focus rings and the
  focused text field; the primary button's hover.
- Ink/gray: everything else — links, borders, primary and secondary
  buttons (a selected choice is an inverted ink chip), icons, badges
  (Host, Ready, Loading), toasts, the connection banner, the lyric-gap
  countdown dots and drain, measure markers, the start marker and early
  stop, the count-in beat widget, and all tab notation glyphs and lines.

**`mono-dark`**:

| Token | Value |
|---|---|
| `--bg` | `#000000` |
| `--surface` | `#111111` |
| `--surface-raised` | `#1a1a1a` |
| `--bar-surface` | `#1f1f1f` |
| `--ink` | `#ffffff` |
| `--ink-dim` | `rgba(255,255,255,0.62)` |
| `--riot` | `#ffffff` (ink) |
| `--hazard` | `#9e9e9e` |
| `--border` | `rgba(255,255,255,0.24)` |
| `--live` / `--focus` | `#30d158` |
| `--live-dim` | `rgba(48,209,88,0.22)` |
| `--lyric-base` | `--ink-dim` |
| `--lyric-active` | `--live` |

**`mono-light`**:

| Token | Value |
|---|---|
| `--bg` | `#ffffff` |
| `--surface` | `#f5f5f5` |
| `--surface-raised` | `#f0f0f0` |
| `--bar-surface` | `#ebebeb` |
| `--ink` | `#000000` |
| `--ink-dim` | `rgba(0,0,0,0.62)` |
| `--riot` | `#000000` (ink) |
| `--hazard` | `#5c5c5c` |
| `--border` | `rgba(0,0,0,0.24)` |
| `--live` / `--focus` | `#007a33` |
| `--live-dim` | `rgba(0,122,51,0.14)` |
| `--lyric-base` | `--ink-dim` |
| `--lyric-active` | `--live` |

The accent was first signal red (`#ff3b30` dark, `#d70500` light). On
2026-11-27 it changed to signal green after comparing two blues and two
greens on a playback screenshot. The light green is a deep `#007a33`
because the sung syllable is *text* on the lyrics ticker's light-gray
strip, where it needs 4.5:1.

**Signature devices — deliberately none:**

- **Bar edge**: a straight edge with a 1px `--ink` rule (`.rule-edge`,
  `border-top`), no `clip-path`. `mono`-scoped
  (`[data-theme='mono-dark'], [data-theme='mono-light']`) like the other
  themes' edges.
- **Progress/readiness fill**: a flat solid bar in `--live`
  (`.plain-fill`) on a `--surface-raised` track — no stripes, segments or
  glow. Same two components and jobs as the other themes' devices
  (`HazardBar.svelte` for readiness, `PlaybackStrip.svelte` for song
  position) and the same `--hazard-fill` mechanism.
- **Motion**: no signature motion. Fills keep the same short linear
  width transition every theme uses; it's dropped under
  `prefers-reduced-motion`. No scanline, no glitch, no tape.
- **Type**: the existing two fonts, unchanged, with no text-shadow
  (`.glitch-text` is inert). The fonts have no weight tokens to tighten,
  so weights stay as they are.

**Contrast (WCAG 2.x, computed; alpha tokens composited over each
surface).** Text needs 4.5:1; the accent as a non-text indicator 3:1.

| Pair | `mono-dark` | `mono-light` |
|---|---|---|
| `--ink` on bg / surface / raised / bar / ticker | 21.0 / 18.9 / 17.4 / 16.5 / 18.1 | 21.0 / 19.3 / 18.4 / 17.6 / 18.8 |
| `--ink-dim` on the same | 7.8 / 7.7 / 7.3 / 7.1 / 7.4 | 6.2 / 6.0 / 6.0 / 5.9 / 6.0 |
| `--hazard` (text) on the same | 7.8 / 7.1 / 6.5 / 6.2 / 6.8 | 6.7 / 6.1 / 5.9 / 5.6 / 6.0 |
| `--live` (sung syllable: text) on the same | 10.4 / 9.3 / 8.6 / 8.2 / 8.9 | 5.5 / 5.0 / 4.8 / 4.6 / 4.9 |
| `--bg` text on `--live` (primary-button hover) | 10.4 | 5.5 |
| `--bg` text on `--hazard` (`.btn-hazard`) | 7.8 | 6.7 |
| Beat cursor (`--live`, opacity 1) on bg | 10.4 | 5.5 |
| Horizontal playhead (`--live` at 0.8) on bg | 6.7 | 3.8 |
| Progress fill (`--live`) on its track | 8.6 | 4.8 |
| Focus ring (`--live`) on bg | 10.4 | 5.5 |
| Current-bar wash (`--live-dim`) on bg | 1.4 | 1.2 |
| `--ink` notation over that wash | 14.9 | 17.2 |

"Ticker" is the lyrics strip's `color-mix(--surface-raised 85%,
transparent)` over the canvas. `--border` (about 1.8–2.2:1) is decorative
and not relied on to convey state. The position strip's label chips are `--ink` on
`--surface` (the first row), in every theme. The beat cursor runs at full strength
in `mono` (`--cursor-beat-opacity: 1`): at the other themes' 0.6 the light
mode's green line would drop to 2.6:1 on white. The current-bar wash is deliberately
faint (well under 3:1): it is supplementary, and a stronger wash muddied
the glyphs under it. Position is always carried by an indicator that
passes — the beat cursor in the paged view, the playhead in the
horizontal view, where the beat cursor is hidden.

## Lyrics Gap Indicator (2026-07-06)

The full-lyrics sheet's gap-timing indicator (ui.md) reuses each theme's
own established visual language for its drain bar — a genuinely
**separate element** from the signature fill device (`--hazard-fill`,
`.hazard-stripes`/`.led-marquee`) that `HazardBar.svelte` uses for
readiness and `PlaybackStrip.svelte` for song position, not another
instance of it, since this bar tracks a different signal (time remaining
in a lyric gap, not session readiness or song position):

- **`riot`**: a hazard-tape-styled drain — the same diagonal-stripe
  visual language as `.hazard-stripes`, `--hazard`-colored, but its own
  element/class, draining (shrinking) rather than filling as the gap
  elapses.
- **`cyberpunk`**: an LED-marquee-styled drain — the same segmented,
  hard-edged block language as `.led-marquee`, `--hazard`-colored, same
  drain-not-fill direction.
- **`mono`**: a flat gray drain (`.gap-drain-plain`, `--hazard`), same
  direction. Gray, not the accent: a gap is a wait, not what's happening
  now. Its lit countdown dot is ink (`--gap-dot-active`), for the same
  reason.

The four countdown dots reuse the existing active/base lyric-text color
roles (the same convention the lyric-line highlight already uses,
`--lyric-active`/`--lyric-base`) — no new color role, just the existing
"what's active right now" meaning applied to a dot instead of a line.

## Color Palette (Tab Notation)

Dark canvas with neon accents (`neon-yellow`, `neon-blue`, `neon-pink`
token names) carrying distinct roles: yellow for note/lyric content,
blue for staff structure, pink for whatever is *active right now*
(cursor, currently-sung lyric). Both dark and light modes are in scope
(see Light/Dark Mode below); light mode needs its own accent treatment —
the neon accents are tuned for a dark background and won't simply invert.
Dark-mode values below are harvested from the prior app's real production
implementation (sync-scroll), not a fresh guess — they're proven, not a
design-pass placeholder. Light mode has no equivalent to harvest (see
Tab Notation & Playback Cursor below) and remains a design-pass detail to
nail down during implementation, per this artifact's general practice of
fixing *direction*, not swatches, until values are actually validated.

**This palette is unchanged by the UI Chrome Redesign above** — it
remains the full neon set, reserved specifically for tab notation's
functional need to differentiate instrument voices, not extended to
the rest of the UI.

### Tab Notation & Playback Cursor

Live-rendered tab notation (infrastructure.md) picks up the neon identity
rather than staying neutral — the score reads as part of the same
glitch/neon world as the rest of the app. Dark-mode values, harvested
from the prior app's production CSS:

| Role | Token | Value | alphaTab resource / class |
|---|---|---|---|
| Note glyphs (fret numbers, notes, stems, beams, bend/slur geometry — everything `mainGlyphColor` covers) | `--tab-foreground` | `#ffe600` (full-brightness neon-yellow) | `mainGlyphColor` (flat — see note below) |
| Ghost notes, ties | `--tab-foreground-dim` | `rgba(255,230,0,0.40)` (dim neon-yellow) | `secondaryGlyphColor` |
| Bar numbers | `--tab-foreground-dim` | same as ghost notes/ties | `barNumberColor` |
| Section labels ("Verse", "Chorus" — `EffectMarker`; `EffectTempo` is suppressed entirely, shown in the app's transport UI instead) | `--tab-foreground-dim` | same as ghost notes/ties — deliberately reused, not a new meaning | `scoreInfoColor` |
| Staff lines | `--tab-ruling-dim` | `rgba(0,207,255,0.40)` (dim neon-blue) | `staffLineColor` |
| Barlines | `--tab-ruling-mid` | `rgba(0,207,255,0.50)` (mid neon-blue, brighter than staff lines so bar boundaries read clearly) | `barSeparatorColor` |
| Playback cursor | — | `neon-pink`, near-opaque | `.at-cursor-bar` / `.at-cursor-beat` |
| Active/currently-sung lyric syllable | — | `neon-pink`, near-opaque — same "active, right now" meaning as the cursor | in-tab `.at-highlight` overlay, full lyrics view line-highlight |
| Base (non-highlighted) lyric text | — | `neon-yellow` | full lyrics view |
| Lobby pre-playback pointer (`Session.lobbyCursorTick`) | — | `neon-yellow` — deliberately *not* pink, distinguishing "someone is pointing here" (anticipatory) from "this is playing right now" (active) | lobby cursor overlay |

**Revised during implementation**: the original plan called for a 3-way
split within `mainGlyphColor` — bright fret-number text, dim default
strokes, and a distinct pink tone for bend/slur geometry — recovered via
direct CSS selectors on alphaTab's live SVG element types (text nodes vs.
stroked paths), on the theory that live rendering's real semantic DOM
would let a modern CSS approach replace the prior app's sentinel-color-
then-CSS-fill-match hack (necessary there only because static
pre-rendered SVG couldn't be recolored any other way).

That plan turned out to be wrong: verified empirically (live-rendered SVG
DOM inspected in a real browser, alphaTab v1.8.3) that every glyph —
fret numbers, stems, beams, bend arrows alike — renders as a `<text>`
element carrying no distinguishing class, only a resource-assigned
`fill`. There is no CSS selector that can separate "fret-number text"
from "default stroke" from "bend geometry" within `mainGlyphColor`; they
are the same role with no sub-structure to target. `mainGlyphColor` is
therefore one flat value (full-brightness, matching the old app's
highest-emphasis choice for legibility), not three.

A feature request has been drafted for `@coderline/alphatab` asking for
either finer-grained resource-color settings or stable semantic classes/
attributes on rendered glyphs, which would let this artifact's original
3-way intent be revisited if it lands upstream. Until then, the flat
value above is the real, current design — not a placeholder.

**Light mode — proposed, not harvested.** The prior app never shipped
light mode for tab notation, and its draft spec was internally
inconsistent (its own sentinel-routing table contradicted its real
dark-mode CSS), so nothing was safe to port. These values are a fresh
design pass: same role-to-color mapping as dark mode, saturated
jewel-tones rather than pastels — deepened, not just inverted, so the
identity stays energetic rather than washed out against a light canvas.
Confidence is lower than the harvested dark-mode table above; treat exact
values as a first pass to refine visually during implementation, not
production-proven like dark mode's.

| Role | Token | Value | alphaTab resource / class |
|---|---|---|---|
| Note glyphs (fret numbers, notes, stems, beams, bend/slur geometry) | `--tab-foreground` | `#8a6a00` (deep amber-gold) | `mainGlyphColor` (flat — see dark-mode note above; same constraint applies) |
| Ghost notes, ties | `--tab-foreground-dim` | `rgba(138,106,0,0.45)` | `secondaryGlyphColor` |
| Bar numbers | `--tab-foreground-dim` | same as ghost notes/ties | `barNumberColor` |
| Section labels | `--tab-foreground-dim` | same as ghost notes/ties | `scoreInfoColor` |
| Staff lines | `--tab-ruling-dim` | `rgba(0,114,168,0.45)` (deep cyan-blue) | `staffLineColor` |
| Barlines | `--tab-ruling-mid` | `rgba(0,114,168,0.60)` | `barSeparatorColor` |
| Playback cursor | — | `#a3134f`, near-opaque (deep rose) | `.at-cursor-bar` / `.at-cursor-beat` |
| Active/currently-sung lyric syllable | — | same deep rose as cursor | in-tab `.at-highlight`, lyrics view line-highlight |
| Base (non-highlighted) lyric text | — | `#8a6a00`, matching notation's default tone | full lyrics view |
| Lobby pre-playback pointer | — | `#8a6a00` — same yellow-family/pink-family split as dark mode | lobby cursor overlay |

**`cyberpunk` theme.** `cyberpunk-dark` reuses this section's existing
dark-mode table as-is — full-brightness neon-yellow/neon-blue is already
the right look, no changes needed. `cyberpunk-light` is a fresh pass
(same lower-confidence caveat as the `riot`-light table above), pushing
cyan/magenta instead of amber/rose to match the Themes section's
"holographic display" concept:

| Role | Token | Value | alphaTab resource / class |
|---|---|---|---|
| Note glyphs (fret numbers, notes, stems, beams, bend/slur geometry) | `--tab-foreground` | `#00b7dd` (deep cyan) | `mainGlyphColor` (flat — same constraint as above) |
| Ghost notes, ties | `--tab-foreground-dim` | `rgba(0,183,221,0.40)` | `secondaryGlyphColor` |
| Bar numbers | `--tab-foreground-dim` | same as ghost notes/ties | `barNumberColor` |
| Section labels | `--tab-foreground-dim` | same as ghost notes/ties | `scoreInfoColor` |
| Staff lines | `--tab-ruling-dim` | `rgba(214,0,107,0.35)` (magenta) | `staffLineColor` |
| Barlines | `--tab-ruling-mid` | `rgba(214,0,107,0.50)` | `barSeparatorColor` |
| Playback cursor | — | `#d6006b`, near-opaque (matches chrome `--riot`) | `.at-cursor-bar` / `.at-cursor-beat` |
| Active/currently-sung lyric syllable | — | same magenta as cursor | in-tab `.at-highlight`, lyrics view line-highlight |
| Base (non-highlighted) lyric text | — | `#00647d`, deep cyan-teal | full lyrics view |
| Lobby pre-playback pointer | — | `#00647d` — same cyan-family/magenta-family split as dark mode | lobby cursor overlay |

**`mono` theme.** Ink and grays only (`brand-colors.ts`
`monoDarkTabColors`/`monoLightTabColors`): every alphaTab resource is the
mode's ink — white in `mono-dark`, black in `mono-light` — at a lower
alpha, so nothing alphaTab paints is tinted. The accent reaches notation
only through the CSS cursor.

| Role | Token | `mono-dark` | `mono-light` | alphaTab resource / class |
|---|---|---|---|---|
| Note glyphs | `--tab-foreground` | `#ffffff` | `#000000` | `mainGlyphColor` |
| Ghost notes, ties, bar numbers, section labels | `--tab-foreground-dim` | white at 0.50 | black at 0.50 | `secondaryGlyphColor`, `barNumberColor`, `scoreInfoColor` |
| Staff lines | `--tab-ruling-dim` | white at 0.35 | black at 0.35 | `staffLineColor` |
| Barlines | `--tab-ruling-mid` | white at 0.55 | black at 0.55 | `barSeparatorColor` |
| Playback cursor (beat) | `--live` | `#30d158`, full strength | `#007a33`, full strength | `.at-cursor-beat` |
| Current-bar highlight | `--live-dim` | `#30d158` at 0.22 | `#007a33` at 0.14 | `.at-cursor-bar` |
| Active/currently-sung lyric syllable | `--lyric-active` | `#30d158` | `#007a33` | `.at-highlight`, lyrics view line-highlight |
| Base lyric text | `--lyric-base` | `--ink-dim` | `--ink-dim` | full lyrics view, ticker |
| Lobby pre-playback pointer | `--live` | `#30d158` | `#007a33` | the same alphaTab cursor (`.at-cursor-beat`) |
| Selection | `--hazard-dim` | gray | gray | `.at-selection` |

## Typography

`--font-display: 'Bungee'` for hero/title moments only (the app
logotype, song title, big state words like READY/LIVE) — bold, blocky,
poster/graffiti energy, more distinctive than the originally-considered
Bebas Neue while staying legible at small sizes. Used with restraint:
everywhere else, including all buttons/labels/lists/forms, is
`--font-mono: 'IBM Plex Mono'` — its typewriter energy suits DIY zine
text, and it shares monospace logic with the tab notation's own fret
numbers. Two roles, not three — restraint over a fuller type system.

Recurring type sizes are tokens in `tokens.css`'s `:root`: `--text-2xs`
(0.625rem) through `--text-2xl` (1.5rem), eight steps. One-off sizes (the
lyrics ticker's own four font steps, a hero word) stay where they're used.
The stacking order is tokens too (`--z-lyrics` … `--z-tooltip`), above
alphaTab's own inline `z-index: 1000` on its cursor layer; `tokens.css`
lists the layers in order.

## Voice & Tone

Terse and utilitarian. Toasts, errors, and empty states state the fact
plainly — no personality, no jokes, no exclamation points. This applies
even though the visual direction (punk rock, loud) is louder; the voice
doesn't have to match the visual volume.

## Motion & Vibe

Motion is theme-scoped, not mode-scoped — see UI Chrome Redesign's
Motion section for `riot` (tape-peel, both modes) and Themes' Cyberpunk
section for `cyberpunk` (glitch fringe + CRT scanline + RGB-split title
text, both modes). `riot` and `cyberpunk` each have exactly one signature
motion identity, expressed identically in both its light and dark
variants, and never share a motion device; `mono` deliberately has none
(Themes › Mono). Progress/readiness fill (`.hazard-stripes` for `riot`,
`.led-marquee` for `cyberpunk`, `.plain-fill` for `mono`) carries
aggregate readiness (`HazardBar.svelte`, before a song loads) and song
position (`PlaybackStrip.svelte`, after) in every theme — one device per
theme, shared by the two components. The full-lyrics sheet's gap-timing drain
bar (Lyrics Gap Indicator, above) reuses each theme's same visual
language but is a separate element with its own job, not a third use of
this device.

## Light/Dark Mode

Both modes are in scope for the initial build. Dark is the default.
Designed in sequence, dark first, with light built as its own pass
against dark's finished bones (layout, type, the persistent Bar) rather
than a mechanical inversion — the void/stage vs. photocopied-flyer
concepts above are deliberately different metaphors, not the same
metaphor with swapped hex values. One `data-theme` attribute on
`<html>` drives both the UI chrome tokens (`tokens.css`) and the tab
notation's own theme (`brand-colors.ts`, `tab-renderer.ts`'s
`setTheme`) — toggling theme anywhere in the app switches both at once.
Toolbar-driven in Storybook too (`@storybook/addon-themes`), so new
components get built against both themes from the start, not retrofitted.
