# Adding a song

How a song gets into the catalog, from buying the tab to playing it in the
live app, including its lyrics, lyric timing and recording. Written for a
person or a coding agent. Some steps need the app's operator today; they're
marked **(operator)**.

## What a song is

One folder in the private catalog repo (`kinda-bad/sts-catalog`, checked out
at `catalog/`), `catalog/<catalogue>/<song>/`, holding:

| File | What it is | In git? |
|------|------------|---------|
| `<Artist>-<Title>-<MM>-<DD>-<YYYY>.gp` | The Guitar Pro tab, every part as one track. | yes |
| `meta.json` | Name, artist, the part list, lyric settings, recording `syncPoints`, optional `defaultStartBar`. | yes |
| `lyrics.lrc` | Synced lyrics, generated from the tab (or from lrclib.net). | yes |
| `consent.json` | Who added the song. The live app won't load a song without it. | yes |
| `recording.mp3` | The real recording, optional. Without it the song plays only with the synth. | **no** (uploaded separately) |

A catalogue folder (`kinda-bad/`, `kinda-bad-ii/`) groups songs. A private
catalogue has a `catalogue.json` key record; to start a new catalogue, ask
the operator.

Pushing the folder to the catalog repo's `main` adds the song to the live app
within a minute or so (`infrastructure.md`, "Catalog Sync"). The recording
isn't in git, so a catalog owner uploads it in the app.

## Who can do what today

| Step | Anyone with the repos | Needs the operator |
|------|----------------------|--------------------|
| 1–6: tab, pipeline, consent, part names, check locally | yes | |
| 7: buy the recording | yes (or ask the operator) | |
| 8–9: sync points, lyric timing | yes, with the recording and the timing tools' Python setup | |
| 10: upload the recording to the server | catalog owners, in the app | or the operator, over `railway ssh` |
| 11: push the song | yes | |

## Steps

Run everything from the app repo's root, after `pnpm install` and
`pnpm build` (`README.md`, Getting Started).

### 1. Get the tab from Songsterr

Download the song from Songsterr as a Guitar Pro file. It arrives named
`Artist-Title-MM-DD-YYYY.gp` (the date is the download date). Keep that
name: the pipeline reads the artist and title from it, splitting at the
first hyphen, so a hyphenated artist (`Jay-Z`) comes out wrong and has to be
fixed in `meta.json` afterwards (step 4).

Check that it's a Guitar Pro 7 or later file: `file <name>.gp` should say
"Zip archive data". The catalog's patch tools can't edit older formats.

Keep an untouched copy in `catalog-originals/<catalogue>/<song>/` (in the
app repo's folder, ignored by git), so a later patch can always be
compared with or redone from the original.

### 2. Run the pipeline

```sh
pnpm --filter @sync-tab-scroll/pipeline extract-lyrics \
  "/path/to/Artist-Title-MM-DD-YYYY.gp" "$PWD/catalog/<catalogue>"
```

Pass an absolute catalogue path: the command runs inside
`packages/pipeline/`, so a relative path lands there. It creates
`catalog/<catalogue>/<song-slug>/` with the `.gp`, `meta.json` and
`lyrics.lrc`.

Where the lyrics come from (`.project/artifacts/pipeline.md` has the
details):

- **The tab has a vocal track with lyrics** (most Songsterr tabs): the
  lyrics and their timing come from the tab itself, syllable by syllable,
  so the app highlights each syllable on its note. Line breaks come from
  lrclib.net's synced lyrics when the tab has none of its own.
- **The tab has no lyrics:** synced lyrics come from lrclib.net, timed by
  line rather than by syllable.
- **Neither:** the song has no lyrics. A vocal track can be built from the
  recording later (step 9).

### 3. Record consent

```sh
pnpm --filter @sync-tab-scroll/pipeline record-consent \
  "$PWD/catalog" <catalogue>/<song-slug> "<your name>"
```

This writes `consent.json` with your name. The live app requires one for
every song.

### 4. Tidy `meta.json`

- **Part names.** The pipeline names each part after its Guitar Pro track,
  which Songsterr writes as `Name | Gear | Role`. Rename each
  `parts[].instrumentName` by hand to `Name (Role, Gear)`, for example
  `Thom Yorke (Vocals, Telefunken U47)`, keeping `trackIndex` as is. Then
  add the song to `docs/catalog-part-names.json` in the app repo, so the
  names can be reapplied if `meta.json` is ever rebuilt.
- **Name and artist:** fix them if the filename couldn't hold them (a
  hyphenated artist, a `?` in the title).
- **`defaultStartBar`** (optional): the bar a run-through starts at, if not
  bar 1.

Re-running the pipeline later keeps all of these (`pipeline.md`,
"Re-running on an existing song").

- **Parts the band doesn't play** (optional): `"unused": true` on a
  `parts` entry lists it last and starts it muted. See "Mark the parts the
  band won't play" in `docs/custom-parts.md`. Unlike the fields above,
  re-running the pipeline drops it today, so restore it from git
  afterwards.

### 5. Check it locally

Run the app (`README.md`; set `DEV_UNLOCK_ALL_CATALOGUES=true` in
`server/.env` to open private catalogues), open the song, and try each part
and the Lyrics part. Tabs from Songsterr are usually right; lyrics placed on
the wrong notes are the common problem (step 9).

### 6. Commit

Commit the folder in the catalog repo. You can push now (the song goes live
with synth audio) or wait for the recording (steps 7–10).

### 7. Buy the recording

Buy the song as a single track from [7digital](https://www.7digital.com)
in MP3. Pick the version the tab follows, normally the studio album track:
a live take or a radio edit won't line up. Save it as `recording.mp3` in
the song's folder. Git ignores it.

It must be constant bitrate: browsers can only estimate seek positions in a
variable-bitrate mp3, so clicking to a bar lands in the wrong place. Check
for a `Xing` header, and re-encode if it has one:

```sh
python3 -c "import sys;print(b'Xing' in open(sys.argv[1],'rb').read(200000))" recording.mp3
ffmpeg -i original.mp3 -map 0:a -c:a libmp3lame -b:a 320k -write_xing 1 recording.mp3
```

Keep the original in `catalog-originals/`. Re-encode **before** fitting
sync points. The app's upload (step 10) refuses a variable-bitrate file and
shows this same command.

### 8. Fit the sync points

`syncPoints` in `meta.json` map the tab's bars onto the recording, so the
cursor and lyrics follow the real song. The method is in
`tools/timing/README.md`. In short:

- **The tab has a vocal track:** force-align the tab's lyrics against the
  recording's vocal stem, and fit a line, or one anchor per 8 bars when the
  band speeds up and slows down.
- **No vocal track:** cross-correlate the tab's drum, bass and guitar notes
  with those stems.

A steady studio take often needs just two points: bar 1 and the end. Record
the result in `docs/catalog-sync-points.json` and a short entry in
`docs/catalog-patches.md` (how the points were measured), and check by ear
in the app with the recording as the audio source.

### 9. Fix the lyric timing

Listen through in the app with the Lyrics part. Common fixes, each with a
tool in `tools/catalog-patches/` (`README.md` there):

- **Lyrics from lrclib are early or late throughout:** shift every
  timestamp: `python3 -I tools/catalog-patches/lrc-shift.py <lyrics.lrc> <ms>`.
- **Tab lyrics land on the wrong notes:** edit the tab's raw lyric line
  (`gp-replace-raw-line.py`), then re-run the pipeline on the song. (A
  re-run drops custom-part markers; on a song with custom parts, restore
  them from git afterwards, `docs/custom-parts.md`.)
- **Different words on a repeat:** add a per-pass lyric line
  (`gp-set-lyric-line.py`).
- **Lines break in the wrong places:** adjust `lyricLineBreaks` in
  `meta.json` and rebuild the `.lrc` (`rebuild-lrc.ts`).
- **No vocal track at all:** build one from the recording
  (`vocal-align.py`, then `vocal-place.py`, then
  `gp-add-vocal-track.py`), so lyrics are timed by syllable.

Record every patch to the `.gp` or `.lrc` in `docs/catalog-patches.md`, by
position only (no lyric text: this repo is public), precise enough to
redo. Notes from listening go, word for word, in the catalog repo's
`LISTENING-NOTES.md` (private, so lyrics are fine there).

### 10. Upload the recording

`recording.mp3` isn't in git. In the app, open "My catalogues" from the
account menu, choose **Recordings** on the song's catalogue, and use
**Upload** (or **Replace**) on the song. You need to be an owner of that
catalogue. Until the song's `syncPoints` are pushed (step 11), it's listed
as "Needs sync points" and doesn't play the recording yet; the upload and
the push can happen in either order.

The operator can still copy it to the server's catalog volume over
`railway ssh` instead. Done that way, upload it **before** pushing the
`syncPoints`: the app notices a new recording when it rescans the catalog,
and the push is what triggers that rescan.

### 11. Push

Push the catalog repo's `main`. Within a minute or so the live app syncs
the song folder and reloads the catalog, with no restart. A session that
already has the song selected sees the changes once the host switches to
another song and back.

## The in-app upload

Catalogue owners can also add a song by uploading a `.gp` in the app ("My
catalogues"), which runs the same pipeline (`README.md`, In-app authoring).
It's turned off on the live site for now (`SONG_UPLOAD_ENABLED=false`). A
song added that way isn't in git, so prefer the steps above.
