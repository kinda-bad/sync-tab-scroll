---
status: approved
branch: fix/private-catalogue-files
created: 2026-11-30
features: [private-catalogue-file-access]
surfaced-defects: []
---

# Plan: Private catalogue files need a signed link

## Goal

A private catalogue's `.gp`, `.lrc` and `recording.mp3` download from
`/catalog/` today for anyone who guesses the path (the folders are named
after the artist and title). After this, they download only through a link
the server handed to a session that can see the catalogue. User,
2026-11-30: fix it before recording uploads (PR #95) merge.

## Scope

**In:**
- Signed links for every file of a song in a private catalogue, minted when
  the server sends a `catalog` message.
- `/catalog/` serves a private catalogue's files only with a valid,
  unexpired signature. Otherwise 404, the same answer as a missing file, so
  the route doesn't reveal which songs exist.
- Public catalogues (and the implicit `default` catalogue) stay unsigned.
- Specs: `infrastructure.md` "What `/catalog/` serves" and Song Catalog
  Delivery; the feature entry.

**Out:**
- Revoking a link before it expires. A link lasts at most about 25 hours,
  and rotating a catalogue's key (its epoch) or restarting the server ends
  every link early.
- Changing how the client fetches files. Links are plain URLs with a query
  string, which `fetch` (alphaTab's `.gp`, the recording, the `.lrc`)
  carries without any change.

## Answers to the feature's open questions

- **How a request proves access:** a signed URL. A cookie doesn't fit:
  unlocking happens over the WebSocket, it covers every participant in the
  session (including anonymous ones), and a WebSocket message can't set a
  cookie. The account cookie doesn't cover anonymous members.
- **Range requests and alphaTab:** signed URLs need no headers, so both
  work. The client fetches all three files with `fetch` today.
- **A link that expires mid-session:** links last 24 to 25 hours. Every
  `catalog` message mints fresh ones, and the client gets one on every
  join, including the automatic rejoin after a dropped connection. A
  session idle past the 12-hour empty timeout is gone anyway.
- **Public catalogues:** stay unsigned.

## Technical Approach

1. **Signing** (`server/src/song-catalog/file-links.ts`, pure, tested
   first). `signFilePath(path, epoch, now, secret)` appends
   `?exp=<unix seconds>&sig=<base64url HMAC-SHA256>`, where the HMAC covers
   the URL path, the catalogue's key epoch and `exp`. `exp` is the start of
   the current hour plus 24 hours, so the same song gets the same link for
   an hour (the client keys songs on `id`, not the URL, but a stable link
   keeps browser caching useful). `verifyFilePath(path, query, epoch, now,
   secret)` checks with `timingSafeEqual` and rejects an expired `exp`.
2. **Secret:** 32 random bytes made at boot and held in memory, no config.
   Sessions live in memory, so a restart already sends every client through
   a fresh join and a fresh `catalog`. It works whether or not accounts are
   on.
3. **Minting:** `visibleCatalog` takes an optional signer. Songs in private
   catalogues get signed `gpFilePath`, `lyricsLrc` and `recordingPath`; the
   loader's stored paths stay unsigned. All six senders of `catalog` already
   go through `visibleCatalog`, and the signer goes on `HandlerContext` so
   each passes it. `authoring-rescan.ts` compares catalogues before and after
   by id only, so links don't trigger extra broadcasts.
4. **Serving** (`catalog-static.ts`): the handler takes the catalog store as
   well as the root. After its existing dot-path, traversal and file-type
   checks, it finds which catalogue the path belongs to: a top-level song
   folder is `default`; otherwise the first path segment is the catalogue
   id. A public catalogue serves as today. A private catalogue needs a
   signature that verifies against the normalized path (decoded and
   resolved, so a signature can't be reused for another file or a `..`
   path) and that catalogue's current epoch. Anything the store doesn't know
   gets a 404. Range requests on a signed link work as before.

## Tests (constitution VII, written first)

- `file-links.test.ts`: round trip; expired; tampered signature; signature
  from file A used on file B; wrong epoch; same link within one hour.
- `catalog-static.test.ts`: private file without a signature 404; with a
  valid one 200; a Range request on it 206; expired 404; another file's
  signature 404; a public and a `default` song without a signature 200; a
  folder the store doesn't know 404.
- `visible-catalog.test.ts`: private songs signed, public ones untouched,
  `null` lyrics and recording stay `null`.
- Existing tests that assert exact private-catalogue paths change to match.

## Complexity Tracking

No new dependency (`node:crypto`). One new module, one new parameter on
`visibleCatalog` and on the static handler.
