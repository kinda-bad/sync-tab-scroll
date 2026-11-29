import type { CatalogSong, Catalogue, Session } from '@sync-tab-scroll/shared';
import type { LoadedCatalog, LoadedCatalogue } from './catalog-loader.js';

/**
 * Filters the server-global catalogue set down to what a single session may
 * actually receive (infrastructure.md Song Catalog Delivery). A **locked,
 * not-yet-unlocked** private catalogue is withheld **entirely** — not only its
 * songs but its metadata (`id`/`name`) too — so the client never learns it
 * exists (that's what makes the picker hide it, and it's why a `catalogue-unlock`
 * carries only a key, never an id). A public catalogue, and a private catalogue
 * this session has already unlocked, are included; the raw `salt`/`hash` are
 * always stripped, never reaching a client.
 *
 * `ownedCatalogueIds` (Phase 2 in-app authoring; infrastructure.md "Per-user
 * visibility") is the third parameter datamodel.md/infrastructure.md describe
 * as `visibleCatalog(catalog, session, userId)`: a catalogue the requesting
 * participant owns (`CatalogueOwnership`, looked up via the `ownerId` index) is
 * visible to *them* even before anyone has unlocked it. `visibleCatalog` itself
 * stays a pure, synchronous filter — callers resolve `userId`'s owned catalogue
 * ids via `ctx.accountStore.getOwnershipsByOwner(userId)` first (async, same
 * pre-resolve-then-filter shape `membershipDerivedUnlocks` already uses for
 * `unlockedCatalogueIds`) and pass the resulting array in here.
 */
export function visibleCatalog(
  catalog: LoadedCatalog,
  session: Pick<Session, 'unlockedCatalogueIds'>,
  ownedCatalogueIds: readonly string[] = [],
): { catalogues: Catalogue[]; songs: CatalogSong[] } {
  const unlocked = new Set(session.unlockedCatalogueIds);
  const owned = new Set(ownedCatalogueIds);
  const isVisible = (c: LoadedCatalogue): boolean => c.public || unlocked.has(c.id) || owned.has(c.id);

  const catalogues: Catalogue[] = catalog.catalogues
    .filter(isVisible)
    .map(({ id, name, public: isPublic }) => ({ id, name, public: isPublic }));
  const visibleIds = new Set(catalogues.map((c) => c.id));
  const songs = catalog.songs.filter((s) => visibleIds.has(s.catalogueId));

  return { catalogues, songs };
}
