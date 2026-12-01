---
plan: plan-private-catalogue-file-access-2026-11-30-1e43.md
generated: 2026-11-30
status: in-progress
---

# Tasks

## Phase 1: Signing

- [x] T001 [artifacts: infrastructure, constitution] Write `server/src/song-catalog/file-links.test.ts` first, then create `file-links.ts`: `createFileLinks(secret)` with `sign(relPath, epoch, now)` returning `exp=…&sig=…` (HMAC-SHA256 over expiry, key epoch and path; expiry 24 hours after the end of the current hour) and `verify` (`timingSafeEqual`, rejects expired, tampered, other-file and other-epoch links); `catalogFileAccess(catalog, links, now)` deciding from the path's catalogue (top-level song folder is `default`) whether a file may be served. Run `pnpm --filter server test` and confirm it passes.
- [x] T002 [artifacts: infrastructure, datamodel] Test first in `visible-catalog.test.ts`, then give `visibleCatalog` optional `links` and `now`: each file of a private catalogue's song gets a signed link; public songs and `null` files are untouched; the loaded catalog isn't changed. `CatalogStore` holds one `fileLinks` made at boot, and every sender of `catalog` passes `ctx.catalogStore.fileLinks`. Run `pnpm --filter server test` and confirm it passes.

## Phase 2: Serving

- [x] T003 [artifacts: infrastructure] Test first in `catalog-static.test.ts`, then make `createCatalogRequestHandler(catalogRoot, canServe)` check access after its dot-path, traversal and file-type checks, answering 404 when refused; `server.ts` passes `catalogFileAccess(() => ctx.catalogStore.get(), ctx.catalogStore.fileLinks)`. Tests: private unsigned 404; signed 200 and a Range request 206; a filename with a space; another file's link, an expired link and any `..` path 404; public unsigned 200; unknown folder 404. Run `pnpm --filter server test` and confirm it passes, then smoke it against a local server with the real catalog.

## Phase 3: Docs and live check

- [x] T004 [artifacts: infrastructure, datamodel] Replace infrastructure.md's note that private files are public with the signed-link design; note the signed query on `gpFilePath` in datamodel.md; record the decisions in the feature entry; stamp both artifacts.
- [ ] T005 After the PR is merged and deployed, on the live site: a private song's tab, lyrics and recording load in a session that unlocked its catalogue, and `curl -sI https://sts.ty-pe.com/catalog/<private catalogue>/<song>/recording.mp3` (no signature) answers 404. Then flip the feature to implemented.
