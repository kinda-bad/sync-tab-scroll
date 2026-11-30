#!/usr/bin/env python3
"""Append a copy of one of a .gp file's tracks, as the start of a custom part.

Usage: python3 -I gp-copy-track.py <in.gp> <source track index> <new track name> <out.gp>

- <source track index>: 0-based, in the score's track order (the same number
  as the song's `meta.json` `parts[].trackIndex`).
- <new track name>: the custom part's name, "Name (Instrument)", e.g.
  "Alex (Guitar)" (docs/custom-parts.md).

The copy is appended after the existing tracks, so their indexes (and the
part names, selected parts and mute preferences keyed on them) don't move.
It keeps the source track's instrument, sound, staff, tuning and chord
diagrams, and copies every bar's contents.

Guitar Pro stores identical bars, voices, beats and notes once and
references them from several places. The copy never shares: every bar gets
its own new Bar, Voice, Beat and Note elements, so a later edit to one bar
of the copy changes only that bar, and never the original track. Rhythm
elements (note lengths) are shared, as they hold no notes.

Every master bar gets one new bar, appended to its `<Bars>` list. New ids
start above the highest existing id of each kind; no existing element or id
changes. `<in.gp>` and `<out.gp>` may be the same file. Rewrites the zip
entry by entry (same order and compression), like the other `.gp` writers
here; nothing else in score.gpif or the other entries changes.

Prints the new track's index and the `meta.json` part entry to add.
"""
import json
import re
import sys
import zipfile

if len(sys.argv) != 5:
    sys.exit(__doc__)
src, source_index, name, dst = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
if "]]>" in name or not name.strip():
    sys.exit("bad track name")

if not zipfile.is_zipfile(src):
    sys.exit(f"{src} isn't a zip: it's an older Guitar Pro format (GP5 or earlier), which this can't edit (docs/custom-parts.md, step 1)")
with zipfile.ZipFile(src) as zin:
    infos = zin.infolist()
    entries = {i.filename: zin.read(i) for i in infos}
gpif = entries["Content/score.gpif"].decode("utf-8")


def section(tag):
    """The top-level <tag>…</tag> section's (start, end) offsets."""
    start = gpif.index(f"\n  <{tag}>") + 1
    end = gpif.index(f"\n  </{tag}>", start) + len(f"\n  </{tag}>")
    return start, end


def elements(tag):
    """id -> full XML of every <tag id="…"> element in its top-level section."""
    start, end = section(tag + "s")
    body = gpif[start:end]
    return {m.group(1): m.group(0) for m in re.finditer(r'<%s id="(\d+)"[^>]*>.*?</%s>' % (tag, tag), body, re.S)}


bars, voices, beats, notes = elements("Bar"), elements("Voice"), elements("Beat"), elements("Note")
next_id = {tag: max(int(i) for i in els) + 1 for tag, els in [("Bar", bars), ("Voice", voices), ("Beat", beats), ("Note", notes)]}

track_list = re.search(r"<MasterTrack>\s*<Tracks>([\d ]+)</Tracks>", gpif)
track_ids = track_list.group(1).split()
if not 0 <= source_index < len(track_ids):
    sys.exit(f"source track index {source_index} out of range: the score has {len(track_ids)} tracks (0-{len(track_ids) - 1})")
new_index = len(track_ids)

tracks_start, tracks_end = section("Tracks")
track_xmls = {m.group(1): m.group(0) for m in re.finditer(r'<Track id="(\d+)"[^>]*>.*?</Track>', gpif[tracks_start:tracks_end], re.S)}
source_track = track_xmls[track_ids[source_index]]
new_track_id = str(max(int(i) for i in track_xmls) + 1)


def take(tag):
    new = str(next_id[tag])
    next_id[tag] += 1
    return new


def with_id(xml, tag, new):
    return re.sub(r'^<%s id="\d+"' % tag, f'<{tag} id="{new}"', xml, count=1)


def replace_list(xml, tag, ids):
    return re.sub(r"<%s>[^<]*</%s>" % (tag, tag), f"<{tag}>{' '.join(ids)}</{tag}>", xml, count=1)


new_xml = {"Bar": [], "Voice": [], "Beat": [], "Note": []}


def copy_note(note_id):
    new = take("Note")
    new_xml["Note"].append(with_id(notes[note_id], "Note", new))
    return new


def copy_beat(beat_id):
    new = take("Beat")
    xml = with_id(beats[beat_id], "Beat", new)
    m = re.search(r"<Notes>([\d ]*)</Notes>", xml)
    if m:
        xml = replace_list(xml, "Notes", [copy_note(n) for n in m.group(1).split()])
    new_xml["Beat"].append(xml)
    return new


def copy_voice(voice_id):
    new = take("Voice")
    xml = with_id(voices[voice_id], "Voice", new)
    m = re.search(r"<Beats>([\d ]*)</Beats>", xml)
    if m:
        xml = replace_list(xml, "Beats", [copy_beat(b) for b in m.group(1).split()])
    new_xml["Voice"].append(xml)
    return new


def copy_bar(bar_id):
    new = take("Bar")
    xml = with_id(bars[bar_id], "Bar", new)
    m = re.search(r"<Voices>([-\d ]*)</Voices>", xml)
    if m:
        xml = replace_list(xml, "Voices", [v if v == "-1" else copy_voice(v) for v in m.group(1).split()])
    new_xml["Bar"].append(xml)
    return new


# One new bar per master bar, copied from the source track's bar there.
master_start, master_end = section("MasterBars")
master_bars = list(re.finditer(r"<MasterBar>.*?</MasterBar>", gpif[master_start:master_end], re.S))
edits = []
for mb in master_bars:
    m = re.search(r"<Bars>([\d -]+)</Bars>", mb.group(0))
    bar_ids = m.group(1).split()
    if len(bar_ids) != len(track_ids):
        sys.exit("a master bar's <Bars> list doesn't have one bar per track")
    edits.append((master_start + mb.start() + m.end(1), " " + copy_bar(bar_ids[source_index])))

track_xml = with_id(source_track, "Track", new_track_id)
track_xml = re.sub(r"<Name>\s*<!\[CDATA\[.*?\]\]>\s*</Name>", lambda m: re.sub(r"<!\[CDATA\[.*?\]\]>", lambda _: f"<![CDATA[{name}]]>", m.group(0), count=1, flags=re.S), track_xml, count=1, flags=re.S)
indent = "    "
edits.append((track_list.end(1), f" {new_track_id}"))
edits.append((gpif.rindex("\n", 0, tracks_end - len("</Tracks>")) + 1, indent + track_xml + "\n"))
for tag in ["Bar", "Voice", "Beat", "Note"]:
    _, end = section(tag + "s")
    close_line = gpif.rindex("\n", 0, end - len(f"</{tag}s>")) + 1
    edits.append((close_line, "".join(indent + x + "\n" for x in new_xml[tag])))
for pos, text in sorted(edits, key=lambda e: e[0], reverse=True):
    gpif = gpif[:pos] + text + gpif[pos:]

with zipfile.ZipFile(dst, "w") as zout:
    for info in infos:
        if info.filename.startswith("__MACOSX") or "/._" in "/" + info.filename:
            continue
        data = gpif.encode("utf-8") if info.filename == "Content/score.gpif" else entries[info.filename]
        zout.writestr(info, data, compress_type=info.compress_type)

counts = ", ".join(f"{len(v)} {k.lower()}s" for k, v in new_xml.items())
print(f"track {new_index} '{name}' copied from track {source_index}: {counts} -> {dst}")
print("Add to meta.json parts (set custom.for and role):")
print(json.dumps({"instrumentName": name, "trackIndex": new_index, "custom": {"for": "<player>"}, "role": "<guitar|bass|vocals|drums|other>"}, indent=2))
