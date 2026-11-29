// Shared server-side input validation (infrastructure.md Input Validation
// section, feedback-input-sanitization-hardening-7a9a F001). Applied at the
// point session-create, session-join, catalogue-unlock, and Phase 2
// authoring routes handle raw client input: control characters and
// HTML/script-like content are rejected outright (not silently stripped or
// truncated), Unicode/emoji pass through unchanged (a real display-name use
// case), and a fixed max length is enforced. A value that fails validation
// is reported back to the caller as an error, never mutated and accepted.

import { isValidCatalogueSlug } from '@sync-tab-scroll/shared';

// Control characters: C0 (0x00-0x1F) and DEL/C1 (0x7F-0x9F).
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/;
// HTML special characters that could form tags/entities.
const HTML_SPECIAL_CHARS = /[<>&"']/;
// Display names may contain an apostrophe or ampersand ("O'Brien", "Tom &
// Jerry"; feedback-prod-walkthrough-2026-11-28-4c03 F001): names are only
// ever rendered as text, never as markup. Angle brackets and double quotes
// stay refused.
const DISPLAY_NAME_REFUSED_CHARS = /[<>"]/;

export type ValidationResult = { ok: true; value: string } | { ok: false };

/**
 * Generalized reject-based field validator (constitution Principle VI —
 * shared by every validation call site rather than re-implemented per
 * field). Rejects (does not sanitize/mutate) input containing control
 * characters, HTML special characters, or exceeding maxLength. Unicode/emoji
 * pass through unchanged.
 */
export function validateField(input: string, maxLength: number): ValidationResult {
  if (CONTROL_CHARS.test(input) || HTML_SPECIAL_CHARS.test(input) || input.length > maxLength) {
    return { ok: false };
  }
  return { ok: true, value: input };
}

export const DISPLAY_NAME_MAX_LENGTH = 64;
const ACTIVATION_KEY_MAX_LENGTH = 256;

export function validateDisplayName(input: string): ValidationResult {
  if (CONTROL_CHARS.test(input) || DISPLAY_NAME_REFUSED_CHARS.test(input) || input.length > DISPLAY_NAME_MAX_LENGTH) {
    return { ok: false };
  }
  return { ok: true, value: input };
}

export function validateActivationKey(input: string): ValidationResult {
  return validateField(input, ACTIVATION_KEY_MAX_LENGTH);
}

/**
 * Catalogue slug check (constitution IX; feedback-code-audit-2026-11-28-0502
 * F001). The slug names a directory under the catalog root, so it passes the
 * shared allow-list (`^[a-z0-9-]+$`, at most 64 characters, `default`
 * reserved) rather than `validateField`'s reject-list.
 */
export function validateSlug(input: string): ValidationResult {
  return isValidCatalogueSlug(input) ? { ok: true, value: input } : { ok: false };
}

export const SONG_TEXT_MAX_LENGTH = 128;

// Characters a song's artist or title may use: letters and marks in any
// script, digits, spaces, and punctuation that can't form path syntax.
// Slashes and backslashes are left out, so the value can never split into
// more than one path segment. An allow-list, per constitution IX.
const SONG_TEXT_ALLOWED = /^[\p{L}\p{M}\p{N}\p{Zs}\p{Pd}\p{Ps}\p{Pe}\p{Pi}\p{Pf}.,!?:;#*+=~@$%^_]+$/u;

/**
 * Artist/title check for the song upload (F001). These are display text that
 * the pipeline reads back from the staged filename, so they keep their case
 * and script ("Sigur Rós"), but they must pass `validateField` and an
 * allow-list with no path separators before going into a path.
 */
export function validateSongTextField(input: string): ValidationResult {
  if (!validateField(input, SONG_TEXT_MAX_LENGTH).ok || !SONG_TEXT_ALLOWED.test(input)) return { ok: false };
  return { ok: true, value: input };
}
