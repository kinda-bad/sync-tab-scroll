import { describe, expect, it } from 'vitest';
import { RESERVED_CATALOGUE_SLUGS, SLUG_MAX_LENGTH, isValidCatalogueSlug, isValidSlug } from './slug.js';

// F001 / constitution IX: a slug becomes a directory name under the catalog
// root, so it's checked against an allow-list, not a reject-list.
describe('isValidSlug', () => {
  it.each(['my-band', 'a', '2024-live', 'x'.repeat(SLUG_MAX_LENGTH)])('accepts %s', (slug) => {
    expect(isValidSlug(slug)).toBe(true);
  });

  it.each(['', '../x', '..', '.', 'a/b', 'a\\b', 'My-Band', 'my band', 'my_band', 'café', 'a\u0000b', 'x'.repeat(SLUG_MAX_LENGTH + 1)])(
    'rejects %j',
    (slug) => {
      expect(isValidSlug(slug)).toBe(false);
    },
  );
});

describe('isValidCatalogueSlug', () => {
  it('reserves the implicit default catalogue id', () => {
    expect(RESERVED_CATALOGUE_SLUGS).toContain('default');
    expect(isValidCatalogueSlug('default')).toBe(false);
  });

  it('accepts an ordinary slug and rejects a malformed one', () => {
    expect(isValidCatalogueSlug('my-band')).toBe(true);
    expect(isValidCatalogueSlug('../x')).toBe(false);
  });
});
