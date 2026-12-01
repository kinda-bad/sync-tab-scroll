---
slug: recording-uploads-for-members
status: tasked
logged: 2026-11-30
plan: plan-recording-uploads-2026-11-30-8122.md
tasks: tasks-recording-uploads-6436.md
---

Find a safe way for band members other than the operator to add a song's
`recording.mp3` (user, 2026-11-30: "find a safe way for other devs to add
recording mp3s").

Today everything about a song except its recording reaches the live app by
pushing to the private catalog repo (`catalog-sync-from-github`). The
recording isn't in git (large, copyrighted audio), so only the operator can
add it, by copying it to the Railway volume over `railway ssh`
(`docs/adding-songs.md` step 10). Recordings are 6–14 MB each, 109 MB for
the current 12 songs.

"Safe" means at least:

- **Private.** Recordings are bought, copyrighted audio. They must never be
  publicly downloadable from wherever they're stored on the way.
- **No server shell access** for members: no Railway credentials or SSH
  keys handed out.
- **Checked before use.** An MP3, under a size limit, constant bitrate (a
  variable-bitrate file makes click-to-seek land in the wrong place), and
  for a song that exists.
- **Recoverable.** Replacing a recording keeps the previous one, as the
  catalog sync backs up files it replaces.
- **Ordered with the sync points.** The app only notices a new recording
  when it rescans the catalog, which today the `syncPoints` push triggers.
  Whatever adds the recording should rescan too, so the order doesn't
  matter.

## Decisions (user, 2026-11-30)

- **Option 2, the in-app upload.** Plan:
  `.project/plans/plan-recording-uploads-2026-11-30-8122.md`.
- **No backups of replaced recordings**: "the mp3 comes from a hard drive
  copy which almost certainly came from a retail site and can be
  redownloaded from there." This replaces the "Recoverable" requirement
  above.

## Options

These were written before the decisions above. Option 2's "back up the old
file" and "(add a backup)" predate the no-backup decision: a replaced
recording is not kept.

1. **Git LFS in the catalog repo.** Members push `recording.mp3` like any
   other file; the catalog sync follows LFS pointers and downloads the
   audio with the same read-only token (GitHub's LFS batch API). One
   workflow for everything, with history. Costs: GitHub LFS storage and
   bandwidth quotas (the org's plan), every clone pulls the audio unless
   LFS is skipped, and the sync needs LFS support.
2. **In-app upload for catalogue owners.** Extend the existing in-app upload
   (`song-upload-route.ts`: owner check, size limit, staging) with a
   "Recording" upload on a song: validate, back up the old file, move it
   into place, rescan. No new storage or credentials; members sign in with
   their existing account. Costs: route and UI work; recordings stay
   outside git, so the volume is their only copy (add a backup).
3. **A private bucket** (Railway bucket or Cloudflare R2) that members
   upload to with scoped credentials, and that the catalog sync copies
   from. Costs: another service and credentials to hand out and rotate.
4. **A separate private recordings repo** synced like the catalog. Simple,
   but it's still multi-MB binaries in git, without LFS's handling.

## To decide

Nothing open. Settled in the plan: refuse a variable-bitrate file with the
command to fix it (no ffmpeg in the image), and owners only, not members
too (user, 2026-11-30); the slug's "for members" predates that.

Related: `catalog-sync-from-github`, `docs/adding-songs.md` (steps 7 and
10), `sync-tabs-to-real-audio`.
