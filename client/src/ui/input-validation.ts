// Non-authoritative client-side validation (T004/T005, ui.md, mirroring
// server/src/input-validation.ts's rules: no control characters, no HTML
// special characters, a fixed max length). This is UX only — surfaces inline
// feedback before submission — and never replaces or weakens the server-side
// reject (infrastructure.md Input Validation) that's the actual enforcement.

import { RESERVED_CATALOGUE_SLUGS, SLUG_MAX_LENGTH, isValidCatalogueSlug } from '@sync-tab-scroll/shared';

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/;
const HTML_SPECIAL_CHARS = /[<>&"']/;

const DISPLAY_NAME_MAX_LENGTH = 64;
const ACTIVATION_KEY_MAX_LENGTH = 256;

/**
 * Returns a human-readable validation error for `input`, or `null` if it's
 * valid. Empty input is treated as valid here (a separate "required" check
 * already gates form submission) — this only flags the same reject
 * conditions the server enforces: control/HTML characters and over-length.
 */
export function fieldValidationError(input: string, maxLength: number, label: string): string | null {
  if (!input) return null;
  if (CONTROL_CHARS.test(input) || HTML_SPECIAL_CHARS.test(input) || input.length > maxLength) {
    return `${label} is invalid`;
  }
  return null;
}

// Display names allow an apostrophe and ampersand ("O'Brien", "Tom &
// Jerry"), mirroring server validateDisplayName
// (feedback-prod-walkthrough-2026-11-28-4c03 F001).
const DISPLAY_NAME_REFUSED_CHARS = /[<>"]/;

/** Says which rule a name breaks, so the person knows what to change. */
export function displayNameError(input: string): string | null {
  if (!input) return null;
  if (input.length > DISPLAY_NAME_MAX_LENGTH) return `Name can be at most ${DISPLAY_NAME_MAX_LENGTH} characters`;
  if (DISPLAY_NAME_REFUSED_CHARS.test(input)) return 'Name can\'t contain <, > or "';
  if (CONTROL_CHARS.test(input)) return 'Name contains a character that isn\'t allowed';
  return null;
}

/**
 * Inline feedback for a catalogue slug, using the server's own rule (shared
 * isValidCatalogueSlug, constitution VI/IX; feedback-code-audit-2026-11-28-0502
 * F037), so the form flags exactly the slugs the server will refuse.
 */
export function catalogueSlugError(input: string): string | null {
  if (!input || isValidCatalogueSlug(input)) return null;
  if (RESERVED_CATALOGUE_SLUGS.includes(input)) return `"${input}" is reserved; choose another slug`;
  return `Use only lowercase letters, digits and hyphens (at most ${SLUG_MAX_LENGTH} characters)`;
}

export function activationKeyError(input: string): string | null {
  return fieldValidationError(input, ACTIVATION_KEY_MAX_LENGTH, 'Activation key');
}

// T006: join-code format, mirroring session-store.ts's JOIN_CODE_PATTERN
// (4 chars, A-Z minus the visually-ambiguous I/O, 2-9 minus the visually-
// ambiguous 0/1) — case-insensitive since entry/lookup is case-insensitive.
const JOIN_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}$/i;

export function joinCodeError(input: string): string | null {
  if (!input) return null;
  return JOIN_CODE_PATTERN.test(input) ? null : 'Session code is invalid';
}
