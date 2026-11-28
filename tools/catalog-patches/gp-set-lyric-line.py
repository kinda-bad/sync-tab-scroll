#!/usr/bin/env python3
"""Set one of a track's lyric lines (text and start bar) in a .gp file.

Usage: python3 -I gp-set-lyric-line.py <in.gp> <track-index> <line-index> <expected-old.txt> <new.txt> <offset> <out.gp>

A variant of gp-replace-raw-line.py for the other lyric lines, e.g. a per-pass
line (feature per-pass-lyrics: on a repeat, GP lyric line k is sung on pass k):
- <track-index> picks the Nth <Track ...> inside <Tracks> (0-based).
- <line-index> picks the Nth <Line> of that track's <Lyrics> (0-based; GP's
  "line 2" is index 1).
- The line's current CDATA must equal <expected-old.txt> exactly (pass
  /dev/null for an empty line), so the script refuses to run on an
  already-patched or different file.
- <new.txt> is written verbatim. <offset> is the line's start bar as GPIF
  stores it: a 0-based bar index (bar 90 as shown in GP is 89).
Rewrites the zip entry by entry (same order, same compression), so no macOS
AppleDouble ._* entries can appear. Nothing else in score.gpif changes.
"""
import re, sys, zipfile

src, track, line_index, old_path, new_path, offset, dst = sys.argv[1:8]
track, line_index, offset = int(track), int(line_index), int(offset)
old = open(old_path, encoding="utf-8").read()
new = open(new_path, encoding="utf-8").read()
assert "]]>" not in new and offset >= 0

with zipfile.ZipFile(src) as zin:
    gpif = zin.read("Content/score.gpif").decode("utf-8")
    pos = gpif.index("<Tracks>")
    for _ in range(track + 1):
        t_start = gpif.index("<Track ", pos)
        pos = t_start + 1
    t_end = gpif.index("</Track>", t_start)
    lyr = gpif.index('<Lyrics dispatched="true">', t_start)
    assert lyr < t_end, f"Track {track} has no <Lyrics> element"
    lyr_end = gpif.index("</Lyrics>", lyr)
    line_re = re.compile(r"<Line>\s*<Text>\s*<!\[CDATA\[(.*?)\]\]>\s*</Text>\s*<Offset>(\d+)</Offset>\s*</Line>", re.S)
    lines = [m for m in line_re.finditer(gpif, lyr, lyr_end)]
    assert line_index < len(lines), f"Track {track} has {len(lines)} lyric lines"
    m = lines[line_index]
    assert m.group(1) == old, f"Track {track} line {line_index} does not match {old_path}; refusing"
    new_gpif = gpif[: m.start(1)] + new + gpif[m.end(1) : m.start(2)] + str(offset) + gpif[m.end(2) :]
    with zipfile.ZipFile(dst, "w") as zout:
        for info in zin.infolist():
            if info.filename.startswith("__MACOSX") or "/._" in "/" + info.filename:
                continue
            data = new_gpif.encode("utf-8") if info.filename == "Content/score.gpif" else zin.read(info)
            zout.writestr(info, data, compress_type=info.compress_type)
print(f"patched {dst}")
