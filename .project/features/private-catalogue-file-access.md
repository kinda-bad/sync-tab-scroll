---
slug: private-catalogue-file-access
status: implemented
logged: 2026-11-30
plan: plan-private-catalogue-file-access-2026-11-30-1e43.md
tasks: tasks-private-catalogue-file-access-5e8b.md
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

Decided (plan-private-catalogue-file-access, user approved 2026-11-30):
signed links minted in each `catalog` message, lasting 24 to 25 hours and
tied to the catalogue's key epoch; public catalogues stay unsigned. See
infrastructure.md "Private catalogue files need a signed link".

Verified live 2026-11-30: an unsigned private recording answers 404, and
Tyler loaded and played a private catalogue's song (tab, lyrics and
recording) through signed links.
