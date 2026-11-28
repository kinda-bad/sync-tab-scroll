---
slug: multiple-vocal-parts
status: backlogged
logged: 2026-11-28
---

Show more than the lead vocal's lyrics (user, 2026-11-28: "think about ways
to incorporate the other vocalist's lyrics"). Today a song has one lyrics
source: one track and one lyric line (`lyricsTrackIndex`, `lyricsLineIndex`
in meta.json), and backing or harmony vocals aren't shown at all. First
case: Do I Wanna Know? has backing vocals alongside the main line.

Options the user raised:
1. **Inline, in parentheses**: the other vocalist's words appear in the same
   lyrics stream, wrapped in "( )", the way printed lyric sheets show
   backing vocals.
2. **Inline, styled differently**: same stream, but a different font, weight
   or color (a theme token, e.g. a dimmer or accent ink) instead of or as
   well as parentheses.
3. **Per-member choice**: each session member picks which vocal part their
   lyrics follow (lead, backing, both), like picking an instrument part, so
   a backing singer sees their own words.

To decide:
- Where backing lyrics come from: another vocal track's lyric line in the
  `.gp` (a backing-vocals track, or a second line on the lead track), and
  how the pipeline finds and names them (meta fields per vocal part).
  Related: Q18 from 2026-11-27 (should backing or harmony vocals with no
  lyric line get notes too?).
- How overlapping words lay out when two parts sing at once: in the
  single-line ticker and the Smooth/horizontal band (stack two rows? a
  thinner second row?), and in the full lyric sheet.
- Whether option 3 is a personal setting (this device) or part of the
  member's part selection, and how it combines with 1 and 2 (e.g. your own
  part bold, others in parentheses).
- Accessibility: a difference in color alone isn't enough; pair it with
  parentheses or a font change.

Related: `per-pass-lyrics` (different words on each pass of a repeat).
