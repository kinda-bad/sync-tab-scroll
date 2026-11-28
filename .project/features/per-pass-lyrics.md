---
slug: per-pass-lyrics
status: implemented
logged: 2026-11-28
---

A repeated bar can have different words on each pass. Today lyrics are
attached to beats in written order, so every pass of a repeated bar shows the
first pass's words. Dirty Little Secret's bars 90–93 repeat (bar 93 is ending
1, bar 94 ending 2), and the recording sings different words in bars 90–92 the
second time. The 2026-11-27 patch dropped those words, because the tab had
written them after the repeat. The user asked (2026-11-28) for the proper fix.

Design (Guitar Pro's own convention, constitution Principle V):
- A track has up to five lyric lines. On a repeat, line k (0-based) is sung on
  pass k. Each line has its own start bar (`<Offset>` in `score.gpif`, 0-based).
- On pass k of a bar, when the lyrics track's line k has any syllable in that
  bar, that pass shows line k's syllables for that bar. Otherwise it shows the
  song's lyrics line, as before. A bar that is played once never reads a pass
  line, so ending bars keep their words.
- The pass lines get the same raw-line treatment as the song line (feedback
  F001): GP-semantics dispatch from the raw text, starting at the line's own
  start bar. The pipeline publishes them as `CatalogSong.lyricsPassLines`
  (datamodel.md), and the server passes them through.
- The shared `unrollSyllables` places them. The pipeline's `.lrc`, the in-tab
  ticker, the horizontal view's lyrics band and the Lyrics part's horizontal
  band all use it. The lyric sheet reads the `.lrc`.
- **Display lines:** a pass line's syllables are their own lines, never mixed
  into the song line's display line. They're grouped by the pass line's own
  newlines (`lineBreaks`; a one-line pass line is one display line). In the
  `.lrc`, a pass-2 entry carries the pass line's own text and timing.
  The alternative, splicing the pass words into the song line's display line
  in place of the words they replace, was rejected because the text of a mixed
  line would have to be assembled from syllables.
- Songs whose lyrics track has no other lines are unchanged: re-running the
  pipeline over all 12 catalog songs gave byte-identical `meta.json` and
  `lyrics.lrc`.

Not covered:
- GP5 files. The legacy reader reads lyric line 1 only, and no GP5 song needs
  this.
- Songs without a raw lyrics line (the per-beat `walkSyllables` fallback) get
  no pass lines.
- `tools/catalog-patches/rebuild-lrc.ts` refuses a song with pass lines, since
  it recovers line texts by counting `.lrc` entries. Use `extract-lyrics`.

Data: the Dirty Little Secret fix (lyric line 2 on track 0 from bar 90, with
the six recovered words) was prepared in `catalog-originals/` on 2026-11-28
and is not yet applied to the catalog.
