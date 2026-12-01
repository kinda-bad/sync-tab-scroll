// Signed links for a private catalogue's files (plan-private-catalogue-file-access).
// `/catalog/` serves a private catalogue's `.gp`, `.lrc` and `recording.mp3`
// only with a signature the server put on the link when it sent the session
// its `catalog` message. A link is a plain query string, so `fetch` carries it
// with no headers, and it works for anonymous participants, who have no cookie.

import * as crypto from 'node:crypto';
import type { LoadedCatalog } from './catalog-loader.js';
import { DEFAULT_CATALOGUE_ID } from './catalog-loader.js';

const HOUR_MS = 60 * 60 * 1000;
/** The shortest a link lasts: it expires 24 hours after the end of the hour it was made in, so 24 to 25 hours, longer than a rehearsal. Every `catalog` message, including the one each (re)join gets, mints fresh links. */
export const LINK_LIFETIME_MS = 24 * HOUR_MS;

export interface FileLinks {
  /** The `exp=…&sig=…` query for `relPath` (relative to the catalog root, `/`-separated, not URL-encoded), under the catalogue's key `epoch`. The same for every `now` within one hour. */
  sign(relPath: string, epoch: number, now: number): string;
  /** True when `query` holds an unexpired signature for exactly `relPath` and `epoch`. */
  verify(relPath: string, query: URLSearchParams, epoch: number, now: number): boolean;
}

/**
 * Signs with `secret`. The server makes one random secret at boot and keeps it
 * in memory (`CatalogStore.fileLinks`): sessions are in memory too, so a
 * restart already sends every client through a fresh join and fresh links.
 */
export function createFileLinks(secret: Uint8Array = crypto.randomBytes(32)): FileLinks {
  const mac = (relPath: string, epoch: number, exp: number): Buffer =>
    crypto.createHmac('sha256', secret).update(`${exp}\n${epoch}\n${relPath}`).digest();

  return {
    sign(relPath, epoch, now) {
      const exp = Math.floor(((Math.floor(now / HOUR_MS) + 1) * HOUR_MS + LINK_LIFETIME_MS) / 1000);
      return `exp=${exp}&sig=${mac(relPath, epoch, exp).toString('base64url')}`;
    },
    verify(relPath, query, epoch, now) {
      const expText = query.get('exp');
      const sig = query.get('sig');
      if (!expText || !sig || !/^\d+$/.test(expText)) return false;
      const exp = Number(expText);
      if (exp * 1000 <= now) return false;
      const given = Buffer.from(sig, 'base64url');
      const expected = mac(relPath, epoch, exp);
      return given.length === expected.length && crypto.timingSafeEqual(given, expected);
    },
  };
}

/**
 * Whether `/catalog/` may serve `relPath` (decoded, normalized, `/`-separated)
 * given the request's query. A top-level song folder belongs to the public
 * `default` catalogue; otherwise the first segment names the catalogue. Public
 * catalogues need nothing; a private one needs a link signed under its current
 * key epoch, so rotating the key ends every link. Paths the catalog doesn't
 * know are refused.
 */
export function catalogFileAccess(
  catalog: () => LoadedCatalog,
  links: FileLinks,
  now: () => number = Date.now,
): (relPath: string, query: URLSearchParams) => boolean {
  return (relPath, query) => {
    const segments = relPath.split('/');
    if (segments.length < 2) return false;
    const { catalogues, songs } = catalog();
    const first = segments[0]!;
    const catalogueId = songs.some((s) => s.catalogueId === DEFAULT_CATALOGUE_ID && s.id === first) ? DEFAULT_CATALOGUE_ID : first;
    const catalogue = catalogues.find((c) => c.id === catalogueId);
    if (!catalogue) return false;
    if (catalogue.public) return true;
    return links.verify(relPath, query, catalogue.epoch ?? 1, now());
  };
}
