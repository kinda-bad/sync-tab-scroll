import type { CatalogSong, Catalogue, Session } from '@sync-tab-scroll/shared';
import type { LoadedCatalog, LoadedCatalogue } from './catalog-loader.js';
import type { FileLinks } from './file-links.js';

const URL_PREFIX = '/catalog/';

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
 *
 * `links` (plan-private-catalogue-file-access): every sender passes
 * `ctx.catalogStore.fileLinks`, and each file of a private catalogue's song
 * gets a signed link, since `/catalog/` serves those only with one. Public
 * songs keep their plain paths. Without `links`, paths are left as loaded.
 */
export function visibleCatalog(
  catalog: LoadedCatalog,
  session: Pick<Session, 'unlockedCatalogueIds'>,
  ownedCatalogueIds: readonly string[] = [],
  links?: FileLinks,
  now: number = Date.now(),
): { catalogues: Catalogue[]; songs: CatalogSong[] } {
  const unlocked = new Set(session.unlockedCatalogueIds);
  const owned = new Set(ownedCatalogueIds);
  const isVisible = (c: LoadedCatalogue): boolean => c.public || unlocked.has(c.id) || owned.has(c.id);

  const catalogues: Catalogue[] = catalog.catalogues
    .filter(isVisible)
    .map(({ id, name, public: isPublic }) => ({ id, name, public: isPublic }));
  const visibleIds = new Set(catalogues.map((c) => c.id));
  const songs = catalog.songs.filter((s) => visibleIds.has(s.catalogueId));
  if (!links) return { catalogues, songs };

  const privateEpochs = new Map(catalog.catalogues.filter((c) => !c.public).map((c) => [c.id, c.epoch ?? 1]));
  const signed = songs.map((song) => {
    const epoch = privateEpochs.get(song.catalogueId);
    if (epoch === undefined) return song;
    const sign = (url: string): string => (url.startsWith(URL_PREFIX) ? `${url}?${links.sign(url.slice(URL_PREFIX.length), epoch, now)}` : url);
    return {
      ...song,
      gpFilePath: sign(song.gpFilePath),
      lyricsLrc: song.lyricsLrc && sign(song.lyricsLrc),
      recordingPath: song.recordingPath && sign(song.recordingPath),
    };
  });
  return { catalogues, songs: signed };
}
