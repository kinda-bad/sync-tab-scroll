---
slug: catalog-sync-from-github
status: implemented
logged: 2026-11-30
---

A push to the private catalog repo reaches the live app by itself (user,
2026-11-30: "can we set up automated pushes to the live app?").

Today the operator uploads changed catalog files to the Railway volume
over `railway ssh` and restarts the server, because the server read
`meta.json` only at startup. A restart drops every live session, since
sessions live only in the server's memory.

## Decisions (user, 2026-11-30)

- **The server pulls.** A GitHub webhook on the catalog repo tells the app
  about a push; the server fetches that commit from GitHub, updates the
  catalog root (`CATALOG_ROOT`, the Railway volume) and reloads the catalog
  in place with `CatalogStore.rescan()`, as the in-app upload already does.
  **No restart**, so live sessions survive. Alternative (rejected): a GitHub
  Action that uploads over `railway ssh` and restarts the server, which drops
  sessions and needs Railway credentials in CI.
- Backlog first, then build. Built directly 2026-11-30 on
  `feat/catalog-sync`, no plan file.

## Settled while writing this up (guesses, each with its alternative)

- **Fetch by file, not by archive.** The server lists the commit's files
  with GitHub's git trees API (`GET /repos/{repo}/git/trees/{sha}?recursive=1`,
  each file with its git blob hash), hashes the files it has the same way,
  and downloads only the files that differ (`GET /repos/{repo}/git/blobs/{sha}`).
  No archive library, and a push that changes one `meta.json` downloads one
  file. Alternative: download the commit's tarball, which needs a tar
  parser (Node has none built in) and moves every file every time.
- **Deletions follow a manifest.** After each sync the server writes the
  list of synced paths and the commit to `.catalog-sync.json` in the
  catalog root. A file is deleted only if the previous sync wrote it and
  the new commit no longer has it. So files git doesn't track (recordings,
  songs uploaded in the app, `.bak` backups) are never touched, and the
  first sync deletes nothing. Alternative: delete everything not in the
  commit, which would delete recordings and uploaded songs.
- **Sync the branch as it is when the sync runs**, not the commit named in
  the webhook. GitHub doesn't guarantee delivery order, so a late delivery
  of an older push would otherwise roll the catalog back. The webhook only
  says "something changed".
- **Writes are staged.** Every changed file is downloaded and its hash
  checked before anything in the catalog root changes. Staged files go in
  `.catalog-sync-staging/` inside the catalog root, on the same volume, so
  each can be renamed into place (a rename across filesystems fails). Then
  the staged files are renamed into place, deletions run, the manifest is
  written, and the catalog is rescanned. A failed download
  changes nothing. A failed rescan keeps the previous catalog in memory
  (`CatalogStore.rescan()`'s existing rule) and is logged.
- **Backups only where git can't restore** (user asked, 2026-11-30, whether
  syncs should back up and what it costs). Before a sync overwrites or
  deletes a file, it copies the file to
  `.catalog-sync-backups/<time>-<commit>/` **unless** the file is exactly
  what the previous sync wrote (the manifest records each file's blob
  hash), since git already has that version. So the copies are only of
  content git doesn't have: a song uploaded in the app at a path git
  tracks, a fix made by hand on the server, or whatever differs on the
  first sync. The newest 20 backup directories are kept. Cost: the tracked
  catalog is about 0.8 MB in all (recordings, about 109 MB, are never
  touched), so even a worst case is a few MB. Alternative: a full copy per
  sync, which would only duplicate what git already keeps.
- **Syncs never overlap**, and a burst of pushes collapses: while a sync
  runs, at most one more is queued, and it syncs the branch as it is then.
- **The webhook route**: `POST /webhooks/catalog`. It checks GitHub's
  `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the shared
  secret, compared in constant time) before reading anything else, caps the
  body size, answers `ping` with 204, ignores pushes to other branches or
  repos with 204, and answers an accepted push with 202 before the sync
  runs. A bad or missing signature is 401. Constitution IX (validate at the
  trust boundary).
- **The server also syncs once at startup**, in the background after it
  starts listening, so a redeploy or a missed webhook can't leave the
  volume behind `main`, and a slow or unreachable GitHub never delays boot.
- **Dot paths are private.** `/catalog/` refuses any path with a segment
  starting with `.`, so the manifest, staging and backups are never
  served, and the catalog loader skips dot directories.
- **The repo's top-level files aren't synced.** Catalog assets always sit
  in a song or catalogue directory; the top level holds the repo's docs
  (`LISTENING-NOTES.md` quotes lyrics, `CUSTOM-PARTS.md` names band
  members), which `/catalog/` would otherwise serve to anyone.
- **A catalog root with a `.git` directory is never synced**, so a
  developer's local catalog checkout can't be overwritten by a stray config.
- **A truncated tree listing fails the sync** (GitHub truncates trees over
  100,000 entries or 7 MB).
- **Git wins over in-app uploads** for paths the repo tracks: a song that's
  in git and re-uploaded in the app reverts at the next sync.
- **Paths are checked**: only regular files (mode `100644`/`100755`) are
  synced; symlinks and submodules are skipped; every path must resolve
  inside the catalog root (`resolveUnder`), or the whole sync is refused.
- **Config** (constitution VIII, `server/.env.example`), all optional; the
  feature is off unless the repo, token and secret are all set:
  - `CATALOG_SYNC_REPO`: `owner/name` of the catalog repo.
  - `CATALOG_SYNC_BRANCH`: default `main`.
  - `CATALOG_SYNC_GITHUB_TOKEN`: a fine-grained token with read-only
    Contents access to that one repo.
  - `CATALOG_SYNC_WEBHOOK_SECRET`: the webhook's shared secret.
- **Recordings stay manual.** `recording.mp3` isn't in git, so it's still
  uploaded by hand; a sync never touches it.
- **Live sessions keep the song as they loaded it.** A session's part list
  (`availableParts`) is set when the host picks the song, and each client
  has already loaded the `.gp`, so a new part (a custom part, say) appears
  once the host switches to another song and back (re-picking the same
  song is a no-op), or in a new session. The
  rescan re-broadcasts the catalog only to sessions whose visible song list
  changed (`rescanAndBroadcastCatalog`, unchanged). Alternative: refresh
  live sessions' part lists and have clients reload the score, which is
  client work for a rare case.

## Operator setup (once)

1. Create the fine-grained GitHub token (read-only Contents on the catalog
   repo) and a random webhook secret.
2. Set the four variables on the Railway service.
3. Add the webhook on the catalog repo: payload URL
   `https://<app host>/webhooks/catalog`, content type `application/json`,
   the secret, "Just the push event".

## To decide

- Whether a sync should also be triggerable by hand (an operator CLI, or
  the webhook's "Redeliver" button, which already works).
- Whether to surface the last sync's commit and time somewhere (a log line
  only, for now).

Specs to update when built: `infrastructure.md` (the sync, the webhook
route, the manifest, the config), the catalog repo's docs (pushing to
`main` updates the live app), and `docs/custom-parts.md` step 6.
