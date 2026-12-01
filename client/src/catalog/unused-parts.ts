import type { CatalogPart } from '@sync-tab-scroll/shared';

/** A part with its index in the list it came from, which `partNames` follows. */
export interface IndexedPart<P extends Pick<CatalogPart, 'unused'> = CatalogPart> {
  part: P;
  i: number;
}

/**
 * Whether the band doesn't play `part` (`CatalogPart.unused`, owner request
 * 2026-11-30). Any truthy value counts: `meta.json` is hand-edited and
 * passed through unchecked. The part lists below and the default mute
 * (preferences.ts mutedByDefault) both use this one test.
 */
export function isUnused(part: Pick<CatalogPart, 'unused'>): boolean {
  return !!part.unused;
}

/**
 * A song's parts split into the ones the band plays and the ones it doesn't
 * (`CatalogPart.unused`, owner request 2026-11-30), each keeping its index.
 * The Song & part picker and Settings › Audio both list the unused ones
 * last, under their own heading.
 */
export function splitUnusedParts<P extends Pick<CatalogPart, 'unused'>>(parts: readonly P[]): { played: IndexedPart<P>[]; unused: IndexedPart<P>[] } {
  const indexed = parts.map((part, i) => ({ part, i }));
  return {
    played: indexed.filter(({ part }) => !isUnused(part)),
    unused: indexed.filter(({ part }) => isUnused(part)),
  };
}
