---
status: approved
branch: feat/recording-uploads
created: 2026-11-30
features: [recording-uploads-for-members]
surfaced-defects: []
---

# Plan: Recording uploads in the app

## Goal

Let a catalogue owner add or replace a song's `recording.mp3` from the app,
so adding a song (`docs/adding-songs.md`) no longer needs the operator's
`railway ssh` for step 10. Option 2 of the feature entry (user, 2026-11-30).

## Scope

**In:**
- `GET /catalogues/:catalogueId/recordings`: the catalogue's songs, each
  with whether it has a recording and whether it has `syncPoints`. Owner
  only.
- `PUT /catalogues/:catalogueId/songs/:songId/recording`: the raw MP3 as the
  request body. Owner only. Validates, writes the file into the song's
  folder, rescans the catalog.
- A **Recordings** panel per catalogue in the "My catalogues" modal
  (`AuthoringModal.svelte`), next to Add song and Co-owners: the song list
  with each song's status and an upload button.
- **Song upload staging fix** (user, 2026-11-30: fold it in). The song
  upload route stages the pipeline's output in `os.tmpdir()` and renames it
  into the catalog volume, which fails with EXDEV on Railway. It moves to a
  staging directory inside the catalog root, like the recording upload.
- Its own on/off switch, `RECORDING_UPLOAD_ENABLED` (default `true`),
  separate from `SONG_UPLOAD_ENABLED`, which stays off on the live site
  until real consent text exists. Recordings are added to songs that
  already passed that gate (consent is per song), so they don't need it.
- Specs: `infrastructure.md` (In-App Authoring: the two routes, the checks),
  `ui.md` (the Recordings panel), `docs/adding-songs.md` steps 7 and 10.

**Out (user, 2026-11-30):**
- **Backups of replaced recordings.** "The mp3 comes from a hard drive copy
  which almost certainly came from a retail site and can be redownloaded
  from there." A replaced file is simply overwritten.
- Re-encoding on the server (no ffmpeg in the image). A variable-bitrate
  file is refused with the command to fix it.
- Deleting a recording from the app.
- Uploads by members who aren't owners (user, 2026-11-30: owners only). Owners can make someone a co-owner
  with an owner invite.
- Fitting sync points. The upload only places the file; sync points still
  come from `tools/timing` and a catalog push.

## Technical Approach

**Route** (`server/src/routes/recording-upload-route.ts`, mounted in
`server.ts` beside the song upload route; constitution III, IX):

1. Off switch first (503), as the song upload does.
2. `requireOwner` (401 anonymous, 403 not an owner), reused from
   `http-util.ts`.
3. `catalogueId` and `songId` must pass `isValidSlug`, and
   `<catalogRoot>/<catalogueId>/<songId>/` must exist and hold a
   `meta.json` (a song folder), found with `resolveUnder`. Otherwise 404, after the owner
   check so a non-owner can't probe.
4. Stream the body to a staging file **inside the catalog root**
   (`.recording-uploads/<random>`), counting bytes as it streams: over
   40 MiB (the largest current recording is 14 MB) is 413 and the partial
   file is deleted. Staging on the same volume lets the final step be an
   atomic rename. The loader and `/catalog/` already ignore
   dot directories (`catalog-sync-from-github`).
5. Validate the staged file (`song-catalog/mp3-check.ts`, pure, tested on
   byte fixtures):
   - Skip an ID3v2 tag (10-byte header plus its synchsafe size).
   - The next bytes must be an MPEG audio frame header (sync `0xFFE`, a
     valid version, layer, bitrate and sample rate), else 400 "not an MP3".
   - **Constant bitrate:** no `Xing` tag in the first frame (an `Info` tag
     is the CBR equivalent and is fine) and no `VBRI` tag, and the first 50
     frame headers all share one bitrate. Otherwise 400 with
     `ffmpeg -i in.mp3 -map 0:a -c:a libmp3lame -b:a 320k -write_xing 1 recording.mp3`
     (`docs/adding-songs.md` step 7).
6. Rename the staged file to `<song folder>/recording.mp3`, replacing any
   previous one atomically, then `rescanAndBroadcastCatalog`. The response
   says whether the song has `syncPoints`: without them the loader treats
   the song as having no recording (it can't be aligned), so the client
   says "uploaded; plays once sync points are added".
7. Staging is removed in `finally` on every path.

**The catalog sync** never touches `recording.mp3` (git doesn't track it),
so an uploaded recording survives every sync. Pushing `syncPoints` later
triggers the rescan that makes the song play its recording, so the upload
and the push can happen in either order.

**List route**: reads each song folder in the catalogue on disk (not the
catalog store, which skips a song with a recording but no sync points as
recording-less): `{ songs: [{ id, name, artist, hasRecording, hasSyncPoints }] }`.

**Song upload staging** (`song-upload-route.ts`): `stagingCatalogRoot`, the
directory the pipeline writes the song folder into and the source of the
final `rename`, is created with `mkdtemp` under
`<catalogRoot>/.song-uploads/` instead of `os.tmpdir()`, so the rename stays
on one filesystem. The staged `.gp` (`stagingRoot`) is only read, never
renamed, so it can stay in `os.tmpdir()`. Cleanup in `finally` is unchanged.
A test asserts the staging directory sits under the catalog root and is
gone afterwards; EXDEV itself can't be reproduced on one local disk.

**Client**: `authoring-api.ts` gains `fetchRecordings` and
`uploadRecording` (a `fetch` with `PUT` and the `File` as the body; upload
progress like the song upload). The panel lists songs with "Recording" /
"No recording" and, for a recording without sync points, "Needs sync
points". A file input per song accepts `.mp3`; the server's error message
is shown as is.

**Replacing a recording during a session**: a client already playing that
song keeps whatever its audio element buffered; its next range request reads
the new file. Uploads happen between rehearsals, so this is accepted, not
handled.

## Phase Breakdown

1. `mp3-check.ts` with tests (ID3 skip, frame header, Xing/Info/VBRI,
   bitrate scan, truncated and non-MP3 input).
2. The upload route with tests: off switch, 401/403, bad ids, missing song,
   413 mid-stream, non-MP3 and VBR 400s, success replaces the file and
   rescans, staging cleaned up on every path, no write outside the song
   folder.
3. The list route with tests.
4. Config (`RECORDING_UPLOAD_ENABLED`, `.env.example`), wiring in
   `server.ts`, and the account info the client already gets reporting
   `recordingUploadEnabled` beside `songUploadEnabled`, so the client can
   hide the panel.
5. Client API and the Recordings panel, with a component test.
6. Song upload staging fix with its test (independent of 1–5).
7. Specs and `docs/adding-songs.md`; check on the live site with a real
   recording.

## Complexity Tracking

No new dependency. The MP3 header check is about 80 lines of byte parsing
instead of a library, since it only needs frame headers and two tag names
(constitution V: no library in the repo does this, and pulling one in for
it is heavier than the check).

## Open Questions

- Whether to also check the recording's length against the tab's (a
  rough guard against uploading the wrong song). Left out: a live take or
  an intro can differ legitimately.
