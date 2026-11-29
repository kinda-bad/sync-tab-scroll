// Slug allow-list (constitution IX; feedback-code-audit-2026-11-28-0502 F001).
// A slug names a directory under the catalog root, so it is checked against
// what it may contain, never against a list of "bad" characters. Shared so
// the server's authoring routes and the pipeline's create-catalogue CLI apply
// one rule (Principle VI). Pure, no Node APIs: the client bundles this
// package.

/** Lowercase ASCII letters, digits and hyphens only: no separators, no dots, nothing a filesystem treats specially. */
export const SLUG_PATTERN = /^[a-z0-9-]+$/;

/** Longest accepted slug. */
export const SLUG_MAX_LENGTH = 64;

/** Catalogue ids a user may not take. `default` is the implicit catalogue for flat top-level songs (datamodel.md Catalogue). */
export const RESERVED_CATALOGUE_SLUGS: readonly string[] = ['default'];

/** True when `input` is a well-formed slug (pattern and length). */
export function isValidSlug(input: string): boolean {
  return input.length <= SLUG_MAX_LENGTH && SLUG_PATTERN.test(input);
}

/** True when `input` is a well-formed slug that isn't a reserved catalogue id. */
export function isValidCatalogueSlug(input: string): boolean {
  return isValidSlug(input) && !RESERVED_CATALOGUE_SLUGS.includes(input);
}
