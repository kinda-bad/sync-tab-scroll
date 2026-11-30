---
slug: private-catalogue-file-access
status: backlogged
logged: 2026-11-30
---

A private catalogue's song files (`.gp`, `.lrc`, `recording.mp3`) download
from `/catalog/` for anyone who knows the path, without the catalogue's
activation key (found 2026-11-30 while building `catalog-sync-from-github`;
user: backlog it). Song folders are named after the artist and title, so
the paths are easy to guess.

Already closed the same day: `/catalog/` serves only `.gp`, `.lrc` and
`.mp3`, so `catalogue.json` (the key record, which allowed offline
guessing of the key), `meta.json` and `consent.json` are no longer public.
Before that, `https://sts.ty-pe.com/catalog/kinda-bad/catalogue.json`
returned 200.

The catalogue unlock is per session (`Session.unlockedCatalogueIds`), and
file requests are plain HTTP fetches by alphaTab and `<audio>`, which carry
no session identity today.

To decide:
- How a file request proves access: a short-lived signed URL per song
  (minted in the `catalog` message for unlocked catalogues), a cookie set
  on unlock, or the account layer's session cookie plus membership.
- Whether `<audio>` range requests and alphaTab's fetch can carry it
  (signed URLs need no headers, so they work for both).
- What happens to a signed URL that expires mid-session (refresh on each
  `catalog` message, or a long enough lifetime for a rehearsal).
- Whether public catalogues stay unsigned.
